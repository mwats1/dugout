import { AUTO_PAUSE, mailbox } from './shared.ts'
import type { Live, Message, Permission, Room, Seat, Snapshot, Turn } from './shared.ts'
import type { Command, Tool } from './schema.ts'
import type { Projection } from './projection.ts'
import {
  addSeat,
  compile,
  getSeat,
  history,
  independent,
  makeMessage,
  newTurn,
  Problem,
  requireThat,
  roster,
} from './inbox.ts'
import type { Runner, Callbacks } from './runner.ts'

type Active = {
  controller: AbortController
  room: Room
  turn: Turn
  live: Live
  activity: string[]
  confirmed: boolean
  timeout?: string
  requests: Map<string, { permission: Permission; answer: (allow: boolean) => void }>
}

export class Engine {
  ledger: Projection
  hosts = new Map<string, Runner>()
  running = new Map<string, Active>()
  changed: () => void = () => {}
  liveChanged: (room: Room) => void = () => this.changed()
  closing = false
  private scheduled = false
  startupMs = 120_000
  cancellationMs = 10_000
  constructor(ledger: Projection) {
    this.ledger = ledger
    ledger.changed = () => {
      this.changed()
      this.schedule()
    }
  }
  register(runner: Runner) {
    const { name } = runner.info
    requireThat(!this.hosts.has(name), `Host “${name}” is already connected.`)
    this.hosts.set(name, runner)
    this.changed()
    this.schedule()
    return () => {
      if (this.hosts.get(name) === runner) this.hosts.delete(name)
      this.changed()
    }
  }
  room(id: string) {
    const room = this.ledger.rooms.get(id)
    requireThat(room, 'Room not found.')
    return room
  }
  snapshot(id?: string): Snapshot {
    const rooms = [...this.ledger.rooms.values()]
      .map((r) => {
        const active = this.activeIn(r)
        return {
          id: r.id,
          name: r.name,
          practice: r.practice,
          created: r.created,
          archived: r.archived,
          paused: r.paused,
          active: active.length,
          count: r.messages.length,
          last: r.messages.at(-1)?.at ?? r.created,
          attention:
            r.messages.filter((m) => m.question && !m.answer).length +
            r.seats.filter((s) => s.error && !s.benched).length +
            active.reduce((n, a) => n + a.requests.size, 0),
        }
      })
      .sort((a, b) => b.last - a.last)
    const current =
      (id && this.ledger.rooms.get(id)) ||
      this.ledger.rooms.get((rooms.find((r) => !r.archived) ?? rooms[0])?.id) ||
      null
    const active = current ? this.activeIn(current) : []
    return {
      rooms,
      room: current,
      hosts: [...this.hosts.values()].map((h) => h.info),
      live: active.map((a) => a.live),
      permissions: active.flatMap((a) => [...a.requests.values()].map((r) => r.permission)),
    }
  }
  liveIn(room: Room) {
    return this.activeIn(room).map((a) => a.live)
  }
  private activeIn(room: Room) {
    return [...this.running.values()].filter((a) => a.room === room)
  }
  private key(room: Room, handle: string) {
    return room.id + '/' + handle
  }

  private checkSeat(room: Room, input: Extract<Command, { type: 'join' }>['seat']) {
    const runner = this.hosts.get(input.host)
    requireThat(runner, `Host ${input.host} is offline.`)
    requireThat(
      runner.info.providers.includes(input.provider),
      `This provider isn't installed on ${input.host}.`,
    )
    const project = runner.info.projects.find((p) => p.path === input.workspace.path)
    requireThat(
      project && (project.git || input.workspace.mode === 'folder'),
      'Choose a valid workspace on this host.',
    )
    return addSeat(room, input)
  }

  execute(id: string, cmd: Command) {
    if (cmd.type === 'create') {
      const room: Room = {
        id: crypto.randomUUID(),
        name: cmd.name,
        created: Date.now(),
        practice: cmd.practice,
        archived: false,
        paused: false,
        turnsSinceHuman: 0,
        seats: [],
        messages: [],
        turns: [],
      }
      for (const seat of cmd.seats) room.seats.push(this.checkSeat(room, seat))
      this.ledger.commit(room.id, { kind: 'create', room })
      return room.id
    }
    const r = this.room(id)
    const commit = this.ledger.commit.bind(this.ledger, id)
    requireThat(!r.archived || cmd.type === 'archive', 'Restore this room to make changes.')
    switch (cmd.type) {
      case 'rename':
        commit({ kind: 'settings', patch: { name: cmd.name } })
        break
      case 'archive': {
        requireThat(!this.activeIn(r).length, 'Stop active turns before archiving.')
        commit({ kind: 'settings', patch: { archived: cmd.value, paused: true } })
        break
      }
      case 'pause':
        commit({
          kind: 'settings',
          patch: { paused: cmd.value, ...(!cmd.value && { turnsSinceHuman: 0 }) },
        })
        break
      case 'join':
        commit({ kind: 'join', seat: this.checkSeat(r, cmd.seat) })
        break
      case 'seat': {
        const { handle, type: _, ...patch } = cmd
        const seat = getSeat(r, handle)
        requireThat(
          !seat.benched || patch.paused !== false,
          'Bring this participant back to the lineup first.',
        )
        commit({
          kind: 'seat',
          handle,
          patch: { ...patch, ...(patch.paused === false && { error: '' }) },
        })
        break
      }
      case 'bench': {
        getSeat(r, cmd.handle)
        requireThat(
          !this.running.has(this.key(r, cmd.handle)),
          'Wait for this turn to finish or stop it first.',
        )
        commit({ kind: 'seat', handle: cmd.handle, patch: { benched: cmd.value, paused: true } })
        break
      }
      case 'dismiss': {
        const s = getSeat(r, cmd.handle)
        const ids = new Set(s.dismissed || [])
        if (cmd.value) {
          requireThat(mailbox(r, s).pending.includes(cmd.id), 'That request has already left the queue.')
          ids.add(cmd.id)
        } else requireThat(ids.delete(cmd.id), 'That request is no longer dismissed.')
        const last = !mailbox(r, s).pending.some((n) => !ids.has(n))
        commit({
          kind: 'seat',
          handle: s.handle,
          patch: { dismissed: [...ids], ...(last && cmd.value && { error: '' }) },
        })
        break
      }
      case 'post':
        this.post(r, makeMessage(r, 'you', cmd))
        break
      case 'answer': {
        const q = r.messages[cmd.id - 1]
        requireThat(q?.question && !q.answer, 'That question is no longer pending.')
        const answer = makeMessage(r, 'you', {
          to: ['@' + q.from],
          body: cmd.body,
          delivery: 'queue',
          visibility: 'direct',
          replyTo: q.id,
        })
        this.post(r, answer)
        break
      }
      case 'pin': {
        requireThat(r.messages[cmd.id - 1], 'Message unavailable.')
        commit({ kind: 'mark', id: cmd.id, patch: { pinned: cmd.value } })
        break
      }
      case 'step': {
        requireThat(r.paused, 'Pause the room first.')
        requireThat(!this.activeIn(r).length, 'Wait for the current turn to finish.')
        const seat = this.ready(r).find((s) => !cmd.handle || s.handle === cmd.handle)
        requireThat(seat, 'No online, unpaused participant has a message waiting.')
        this.start(r, seat)
        break
      }
      case 'stop': {
        const active = this.running.get(this.key(r, cmd.handle))
        requireThat(active, 'This participant is already idle.')
        this.stop(active)
        break
      }
      case 'permission': {
        const request = this.activeIn(r)
          .map((a) => a.requests.get(cmd.id))
          .find(Boolean)
        requireThat(request, 'This permission request is no longer pending.')
        request.answer(cmd.allow)
        break
      }
      default:
        throw new Problem('Unsupported action.')
    }
    return id
  }

  private post(room: Room, message: Message) {
    if (message.from === 'you') {
      // Both the inline answer and the reply composer can resolve a question.
      // A reference forwarded to someone else leaves it pending for the asker.
      const parent = message.replyTo && room.messages[message.replyTo - 1]
      const answered =
        parent &&
        parent.question &&
        !parent.answer &&
        message.visibility !== 'independent' &&
        message.recipients.includes(parent.from)
      this.ledger.commit(
        room.id,
        ...(answered ? [{ kind: 'mark' as const, id: parent.id, patch: { answer: message.id } }] : []),
        { kind: 'post', message },
        { kind: 'settings', patch: { turnsSinceHuman: 0 } },
      )
    } else this.ledger.commit(room.id, { kind: 'post', message })
    if (message.delivery === 'interrupt') {
      for (const handle of message.recipients) {
        const a = this.running.get(this.key(room, handle))
        if (a) this.stop(a)
      }
    }
    return { id: message.id, recipients: message.recipients }
  }
  private tool(a: Active, seat: Seat, tool: Tool) {
    const { room: r, turn } = a
    requireThat(!a.controller.signal.aborted && turn.status === 'active', 'This turn ended.')
    if (tool.name === 'room_roster') return roster(r)
    if (tool.name === 'room_history') {
      const result = history(r, seat, turn, tool.input)
      const ids = [...new Set([...turn.history, ...result.messages.map((m) => m.id)])]
      if (ids.length !== turn.history.length)
        this.ledger.commit(r.id, { kind: 'turn', id: turn.id, patch: { history: ids } })
      return result
    }
    requireThat(
      !independent(r, turn),
      'Finish your independent answer first. Messaging is off for this turn.',
    )
    const ask = tool.name === 'room_ask_human'
    const input = ask
      ? {
          body: tool.input.question,
          to: ['@you'],
          delivery: 'queue' as const,
          visibility: 'direct' as const,
        }
      : tool.input
    const m = makeMessage(r, seat.handle, input)
    m.turn = turn.id
    if (ask) m.question = true
    return this.post(r, m)
  }

  private ready(room: Room) {
    return room.seats
      .filter(
        (s) =>
          !s.benched &&
          !s.paused &&
          this.hosts.has(s.host) &&
          !this.running.has(this.key(room, s.handle)),
      )
      .map((s) => ({ s, first: mailbox(room, s).pending[0] }))
      .filter((x) => x.first != null)
      .sort((a, b) => a.first - b.first)
      .map((x) => x.s)
  }
  private schedule() {
    if (this.scheduled || this.closing) return
    this.scheduled = true
    queueMicrotask(() => {
      this.scheduled = false
      if (this.closing) return
      for (const room of this.ledger.rooms.values()) {
        if (room.paused || room.archived) continue
        for (const seat of this.ready(room)) {
          if (room.turnsSinceHuman >= AUTO_PAUSE) {
            this.ledger.commit(room.id, { kind: 'settings', patch: { paused: true } })
            break
          }
          this.start(room, seat)
        }
      }
    })
  }

  private start(room: Room, seat: Seat) {
    const runner = this.hosts.get(seat.host)!
    const key = this.key(room, seat.handle)
    const turn = newTurn(room, seat)
    this.ledger.commit(room.id, { kind: 'start', turn })
    const a: Active = {
      room,
      turn: room.turns[turn.id - 1],
      controller: new AbortController(),
      requests: new Map(),
      live: { handle: seat.handle, status: 'Starting', preview: '' },
      activity: [],
      confirmed: false,
    }
    this.running.set(key, a)
    void this.run(a, seat, runner)
  }
  private stop(a: Active) {
    a.live.stopping = true
    a.controller.abort()
    for (const r of a.requests.values()) r.answer(false)
    this.changed()
  }
  private callbacks(a: Active, seat: Seat): Callbacks {
    const {
      room,
      turn,
      controller: { signal },
    } = a
    const valid = () => turn.status === 'active' && !signal.aborted
    return {
      signal,
      ready: (session, cwd) => {
        requireThat(valid(), 'Turn ended.')
        requireThat(
          session && (!seat.session || seat.session === session),
          'Session changed unexpectedly. Resume the original session to continue.',
        )
        requireThat(!seat.cwd || cwd === seat.cwd, 'The workspace moved. Restore it before continuing.')
        if (!seat.session)
          this.ledger.commit(room.id, { kind: 'seat', handle: seat.handle, patch: { session, cwd } })
        a.confirmed = true
        a.live.status = 'Working'
        this.liveChanged(room)
      },
      activity: (text) => {
        if (!valid()) return
        a.live.status = text.slice(0, 180)
        if (a.activity.at(-1) !== a.live.status) a.activity = [...a.activity.slice(-29), a.live.status]
        this.liveChanged(room)
      },
      preview: (text) => {
        if (!valid()) return
        a.live.preview = text.slice(-2400)
        this.liveChanged(room)
      },
      permission: (title, detail) =>
        new Promise((resolve) => {
          if (!valid()) return resolve(false)
          const id = crypto.randomUUID()
          const permission = { id, handle: seat.handle, title, detail }
          a.requests.set(id, {
            permission,
            answer: (allow) => {
              a.requests.delete(id)
              resolve(allow)
              this.changed()
            },
          })
          this.changed()
        }),
      tool: async (request) => this.tool(a, seat, request),
    }
  }
  private async run(a: Active, seat: Seat, runner: Runner) {
    const { room, turn } = a
    const { handle, workspace, provider, model, session } = seat
    const blind = independent(room, turn)
    let result = '',
      error = ''
    const startTimer = setTimeout(() => {
      if (a.confirmed) return
      a.timeout =
        'The provider did not confirm a session within two minutes. Check the CLI login before retrying.'
      this.stop(a)
    }, this.startupMs)
    // A worker can lose the cancellation request while the connection still looks alive.
    // Keep the inbox and pause the seat rather than dispatching a second writer.
    const grace = Promise.withResolvers<never>()
    let stopTimer: ReturnType<typeof setTimeout> | undefined
    a.controller.signal.addEventListener(
      'abort',
      () => {
        clearTimeout(startTimer)
        stopTimer = setTimeout(() => {
          a.timeout = 'Cancellation unconfirmed. Check the host and its working files before retrying.'
          grace.reject(new Error(a.timeout))
        }, this.cancellationMs)
      },
      { once: true },
    )
    try {
      const job = runner.run(
        {
          room: room.id,
          handle,
          workspace,
          provider,
          model,
          session,
          independent: !!blind,
          prompt: compile(room, seat, turn),
        },
        this.callbacks(a, seat),
      )
      result = (await Promise.race([job, grace.promise])).trim()
      requireThat(a.confirmed && seat.session, 'The provider did not confirm a session.')
      requireThat(
        result || room.messages.some((m) => m.turn === turn.id),
        'The session finished without a reply.',
      )
    } catch (err) {
      error = (err instanceof Error ? err.message : String(err)).slice(0, 1600) || 'Turn failed.'
    }
    clearTimeout(startTimer)
    clearTimeout(stopTimer)
    if (a.timeout) error = a.timeout
    for (const r of a.requests.values()) r.answer(false)
    this.running.delete(this.key(room, handle))
    const stopped = a.controller.signal.aborted && !this.closing && !a.timeout
    if (this.closing) error = 'Server stopped during this turn. Check the workspace before retrying.'
    const finish = {
      kind: 'turn' as const,
      id: turn.id,
      patch: { end: Date.now(), activity: a.activity },
    }
    const commit = this.ledger.commit.bind(this.ledger, room.id)
    if (stopped) {
      commit({ ...finish, patch: { ...finish.patch, status: 'stopped' } })
    } else if (error) {
      commit(
        { ...finish, patch: { ...finish.patch, status: 'failed', error } },
        { kind: 'seat', handle, patch: { paused: true, error } },
      )
    } else {
      const done = { ...finish, patch: { ...finish.patch, status: 'done' as const } }
      if (!result) commit(done)
      else {
        const direct = turn.inbox.some((id) => room.messages[id - 1].visibility !== 'room')
        const reply = makeMessage(room, handle, {
          body: result,
          to: direct ? ['@you'] : [],
          replyTo: blind?.id ?? turn.inbox.at(-1),
          delivery: 'queue',
          visibility: direct ? 'direct' : 'room',
        })
        reply.turn = turn.id
        commit(done, { kind: 'post', message: reply })
      }
    }
  }
  async close() {
    this.closing = true
    for (const a of this.running.values()) this.stop(a)
    for (const runner of this.hosts.values()) runner.close?.()
    while (this.running.size) await new Promise((resolve) => setTimeout(resolve, 10))
    this.ledger.close()
  }
}
