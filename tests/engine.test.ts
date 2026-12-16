import assert from 'node:assert/strict'
import { test } from 'node:test'
import { setTimeout as wait } from 'node:timers/promises'
import { join } from 'node:path'
import { allowed, AUTO_PAUSE, mailbox, suggestHandle } from '../src/shared.ts'
import { Engine } from '../src/engine.ts'
import { Ledger } from '../src/ledger.ts'
import { action, roomTool } from '../src/schema.ts'
import { newTurn } from '../src/inbox.ts'
import { host, seat, table, temp, until } from './helpers.ts'

test('a broadcast and a later implementation request reuse the same seat and only carry unread mail', async (t) => {
  const { room, post, done, jobs } = table(t)
  post('Find a fix')
  await done(2)
  assert.equal(room.messages.length, 3)
  assert.equal(jobs.length, 2)
  assert.deepEqual(
    jobs.map((j) => j.handle),
    ['red', 'blue'],
  )
  post('Implement it', ['@blue'])
  await done(3)
  assert.equal(jobs[2].session, 'blue-original')
  assert.ok(!jobs[2].prompt.includes('Find a fix'))
  assert.deepEqual(room.turns[2].inbox, [4])
  assert.deepEqual(mailbox(room, room.seats[0]).pending, [])
})

test('queue resolves duties at send, deduplicates handles and never turns typos into broadcasts', async (t) => {
  const { act, post, room, done } = table(t, [seat('red', { duties: ['build'] }), seat('blue')])
  act({ type: 'pause', value: true })
  post('First', ['#build', '@red', '#build'])
  act({ type: 'seat', handle: 'red', duties: [] })
  assert.throws(() => post('Lost', ['#build']), /No other participant/)
  assert.throws(() => post('Lost', ['@unknown']), /No other participant/)
  assert.throws(() => post('Lost', [], { visibility: 'direct' }), /recipient/)
  act({ type: 'seat', handle: 'blue', duties: ['build'] })
  post('Second', ['#build'])
  assert.deepEqual(
    room.messages.map((m) => m.recipients),
    [['red'], ['blue']],
  )
  act({ type: 'step' })
  assert.throws(() => act({ type: 'step' }), /current turn/)
  await done(1)
  assert.ok(room.paused)
  assert.equal(room.turns[0].handle, 'red')
  act({ type: 'seat', handle: 'blue', paused: true })
  act({ type: 'pause', value: false })
  await wait(10)
  assert.equal(room.turns.length, 1)
  act({ type: 'seat', handle: 'blue', paused: false })
  await done(2)
  assert.equal(room.turns[1].handle, 'blue')
})

test('joining with selected history is passive, frozen and enforced even through history tools', async (t) => {
  let read: unknown
  const { room, act, post, done, jobs } = table(t, [seat('red', { paused: true })], async (_, io) => {
    read = await io.tool(roomTool.parse({ name: 'room_history', input: {} }))
    return 'OK'
  })
  post('Selected', [])
  post('Do not share', [])
  post('Private', ['@red'], { visibility: 'direct' })
  act({ type: 'pin', id: 1, value: true })
  assert.throws(() => act({ type: 'join', seat: seat('eager', { seed: [3] }) }), /room-visible/)
  act({ type: 'join', seat: seat('blue', { seed: 'pins' }) })
  act({ type: 'pin', id: 1, value: false })
  act({ type: 'pin', id: 2, value: true })
  act({ type: 'join', seat: seat('green', { seed: [2] }) })
  act({ type: 'join', seat: seat('yellow', { seed: 'all' }) })
  act({ type: 'join', seat: seat('blank') })
  assert.deepEqual(
    room.seats.slice(1).map((s) => s.seed),
    [[1], [2], [1, 2], []],
  )
  post('Future note', [])
  await wait(10)
  assert.equal(room.turns.length, 0)
  post('Please inspect', ['@blue'])
  await done(1)
  assert.deepEqual(room.turns[0].background, [1])
  assert.ok(!jobs[0].prompt.includes('Future note'))
  assert.ok(!JSON.stringify(read).includes('Do not share'))
  assert.ok(!JSON.stringify(read).includes('Private'))
  assert.ok(JSON.stringify(read).includes('Future note'))
  assert.deepEqual(room.turns[0].history, [1, 4, 5])
})

test('a room follower only wakes for an address. History reads never consume an outstanding request', async (t) => {
  const gate = Promise.withResolvers<void>()
  const { room, act, post, calls, done } = table(
    t,
    [seat('red', { context: 'room' }), seat('blue', { context: 'pins' })],
    async () => {
      await gate.promise
      return 'yes'
    },
  )
  t.after(() => gate.resolve())
  post('A', [])
  post('B', [])
  act({ type: 'pin', id: 2, value: true })
  post('Go')
  await until(() => calls.length === 2)
  assert.deepEqual(
    room.turns.map((t) => t.background),
    [[1, 2], [2]],
  )
  post('Next', ['@red'])
  await calls[0].tool(roomTool.parse({ name: 'room_history', input: {} }))
  gate.resolve()
  await done(3)
  assert.deepEqual(room.turns[2].inbox, [4])
  await assert.rejects(calls[0].tool(roomTool.parse({ name: 'room_roster', input: {} })), /turn ended/)
})

test('a peer can hand off, ask a human and await an answer without a message loop', async (t) => {
  const { act, post, done, room, jobs } = table(t, undefined, async (job, io) => {
    if (job.handle === 'red') {
      await io.tool(roomTool.parse({ name: 'room_post', input: { body: 'Verify', to: ['@blue'] } }))
      return ''
    }
    if (!job.session) {
      await io.tool({ name: 'room_ask_human', input: { question: 'Use UTC?' } })
      return ''
    }
    return 'Understood.'
  })
  post('Begin', ['@red'])
  await done(2)
  assert.ok(room.messages[2].question)
  assert.equal(allowed(room.seats[0], room.messages[2]), false)
  act({ type: 'answer', id: 3, body: 'Yes' })
  assert.throws(() => act({ type: 'answer', id: 3, body: 'Again' }), /no longer pending/)
  await done(3)
  assert.equal(room.messages[2].answer, 4)
  assert.equal(room.messages.at(-1)?.visibility, 'direct')
  assert.equal(jobs[2].session, 'blue-original')
  assert.deepEqual(
    room.turns.map((t) => t.handle),
    ['red', 'blue', 'blue'],
  )
})

test('a forwarded question is pending until a reply reaches the asker', async (t) => {
  const { act, post, room, done } = table(t, undefined, async (_, io) => {
    await io.tool({ name: 'room_ask_human', input: { question: 'Keep this file?' } })
    return ''
  })
  post('Check the repo', ['@blue'])
  await done(1)
  act({ type: 'pause', value: true })
  post('Any thoughts?', ['@red'], { replyTo: 2 })
  assert.equal(room.messages[1].answer, undefined)
  post('Keep it', ['@blue'], { visibility: 'direct', replyTo: 2 })
  assert.equal(room.messages[1].answer, 4)
  post('Especially the first paragraph', ['@blue'], { visibility: 'direct', replyTo: 2 })
  assert.equal(room.messages[1].answer, 4)
})

test('independent prompts get separate turns and no access to peer answers or subsequent posts', async (t) => {
  const { room, act, post, done } = table(t, undefined, async (job, io) => {
    if (!job.independent) return 'Regular'
    await assert.rejects(
      io.tool({ name: 'room_ask_human', input: { question: 'Can I ask?' } }),
      /Messaging is off/,
    )
    const result = await io.tool(roomTool.parse({ name: 'room_history', input: {} }))
    assert.doesNotMatch(JSON.stringify(result), /blue take|red take|After/)
    return job.handle + ' take'
  })
  act({ type: 'pause', value: true })
  post('Original')
  post('Compare', ['@all'], { visibility: 'independent' })
  post('After', [])
  for (let i = 0; i < 4; i++) {
    act({ type: 'step' })
    await done(i + 1)
  }
  assert.deepEqual(
    room.turns.map((t) => t.inbox),
    [[1], [1], [2], [2]],
  )
  const replies = room.messages.filter((m) => m.replyTo === 2)
  assert.equal(replies.length, 2)
  for (const m of replies) {
    assert.equal(m.visibility, 'direct')
    assert.ok(
      !allowed(
        room.seats.find((s) => s.handle !== m.from)!,
        m,
      ),
    )
  }
})

test('interrupt cancels the old turn, discards stale output and respects a paused room', async (t) => {
  const { room, act, post, jobs, done } = table(t, [seat('red')], async (job, io) => {
    if (!job.session) {
      await new Promise((resolve) => io.signal.addEventListener('abort', resolve, { once: true }))
      return 'stale output'
    }
    return 'changed course'
  })
  post('Start')
  await until(() => jobs.length === 1)
  act({ type: 'pause', value: true })
  post('Change direction', ['@red'], { delivery: 'interrupt' })
  await done(1)
  assert.equal(room.turns[0].status, 'stopped')
  assert.deepEqual(mailbox(room, room.seats[0]).pending, [2])
  act({ type: 'step' })
  await done(2)
  assert.deepEqual(
    room.messages.map((m) => m.body),
    ['Start', 'Change direction', 'changed course'],
  )
})

test('a provider failure holds the inbox, requires explicit retry, and blocks a session reset', async (t) => {
  let n = 0
  const { room, post, act, done, jobs } = table(t, [seat('red')], async (_, io) => {
    if (!n++) throw new Error('Failed build')
    if (n === 2) io.ready('replacement', '/tmp/room')
    return 'done'
  })
  post('Run')
  await done(1)
  assert.ok(room.seats[0].paused)
  assert.deepEqual(mailbox(room, room.seats[0]).pending, [1])
  act({ type: 'seat', handle: 'red', paused: false })
  await done(2)
  assert.match(room.seats[0].error!, /Session changed/)
  act({ type: 'seat', handle: 'red', paused: false })
  await done(3)
  assert.ok(!room.seats[0].error)
  assert.equal(jobs[2].session, 'red-original')
  assert.deepEqual(
    room.turns.map((t) => t.status),
    ['failed', 'failed', 'done'],
  )
})

test('autonomous exchanges have a hard human-reset turn limit', async (t) => {
  const { room, post, done, act } = table(t, undefined, async (job, io) => {
    await io.tool(
      roomTool.parse({
        name: 'room_post',
        input: { to: [job.handle === 'red' ? '@blue' : '@red'], body: 'again' },
      }),
    )
    return ''
  })
  post('Start', ['@red'])
  await done(AUTO_PAUSE)
  assert.equal(room.turns.length, AUTO_PAUSE)
  assert.ok(room.paused)
  act({ type: 'step' })
  await done(AUTO_PAUSE + 1)
  assert.equal(room.turns.length, AUTO_PAUSE + 1)
  assert.ok(room.paused)
})

test('approvals are scoped to the active turn and rejected after cancellation', async (t) => {
  let granted = true
  const { room, engine, post, act, done } = table(t, [seat('red')], async (_, io) => {
    granted = await io.permission('Run?', 'echo ok')
    return 'done'
  })
  post('Start')
  await until(() => engine.snapshot().permissions.length)
  const id = engine.snapshot().permissions[0].id
  act({ type: 'stop', handle: 'red' })
  await done(1)
  assert.equal(granted, false)
  assert.equal(room.turns[0].status, 'stopped')
  assert.throws(() => act({ type: 'permission', id, allow: true }), /no longer pending/)
})

test('a restart reconstructs original session, pin, pending mail and crashed turns from SQLite', async (t) => {
  const file = join(await temp(t), 'ledger.sqlite')
  const engine = new Engine(new Ledger(file))
  engine.register({
    info: host,
    run: async () => {
      throw new Error('unexpected')
    },
  })
  const id = engine.execute('', action.parse({ type: 'create', name: 'Replay', seats: [seat('red')] }))
  engine.execute(id, action.parse({ type: 'pause', value: true }))
  engine.execute(id, action.parse({ type: 'post', to: ['@red'], body: 'Work' }))
  engine.execute(id, action.parse({ type: 'pin', id: 1, value: true }))
  const room = engine.room(id)
  engine.ledger.commit(
    id,
    { kind: 'start', turn: newTurn(room, room.seats[0]) },
    { kind: 'seat', handle: 'red', patch: { session: 'persisted' } },
  )
  await engine.close()
  const copy = new Ledger(file)
  const rebuilt = copy.rooms.get(id)!
  assert.equal(rebuilt.seats[0].session, 'persisted')
  assert.ok(rebuilt.messages[0].pinned)
  assert.ok(rebuilt.seats[0].paused)
  assert.equal(rebuilt.turns[0].status, 'failed')
  assert.deepEqual(mailbox(rebuilt, rebuilt.seats[0]).pending, [1])
  copy.close()
})

test('handles are stable, duplicates auto-suffix, shared workspaces cannot silently diverge', async (t) => {
  const { room, act, post } = table(t)
  assert.equal(suggestHandle('Red', ['red', 'red-2']), 'red-3')
  assert.throws(() => act({ type: 'join', seat: seat('red') }), /taken/)
  assert.throws(() => act({ type: 'join', seat: seat('you') }), /taken/)
  assert.throws(
    () => act({ type: 'join', seat: seat('green', { workspace: { mode: 'folder', path: 'project' } }) }),
    /shares one workspace/,
  )
  assert.equal(room.seats.length, 2)
  act({ type: 'archive', value: true })
  assert.throws(() => post('should fail'), /Restore/)
  act({ type: 'archive', value: false })
  assert.ok(room.paused)
})
