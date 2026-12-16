import type { Callbacks, Job, Runner } from './runner.ts'
import type { Message, Room } from './shared.ts'
import { seatInput } from './schema.ts'
import { addSeat, makeMessage, newTurn } from './inbox.ts'

function wait(ms: number, signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    signal.throwIfAborted()
    const abort = () => {
      clearTimeout(timer)
      reject(signal.reason)
    }
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', abort)
      resolve()
    }, ms)
    signal.addEventListener('abort', abort, { once: true })
  })
}

export const practiceProject = { path: 'Mixtape', git: false }
const session = (handle: string) => 'practice-' + handle

/** A tiny, local conversation fixture. Uses the same queue and room tools as the real adapters. */
export function example(): Room {
  const now = Date.now() - 240000
  const room: Room = {
    id: crypto.randomUUID(),
    name: 'Smarter shuffle',
    created: now,
    practice: true,
    paused: false,
    archived: false,
    turnsSinceHuman: 0,
    seats: [],
    messages: [],
    turns: [],
  }
  for (const [handle, duties] of [
    ['nova', []],
    ['moss', ['review']],
    ['atlas', ['build']],
  ] as const) {
    room.seats.push({
      ...addSeat(
        room,
        seatInput.parse({
          handle,
          duties,
          provider: 'demo',
          host: 'practice',
          workspace: { path: practiceProject.path, mode: 'folder' },
        }),
      ),
      session: session(handle),
      cwd: practiceProject.path,
    })
  }
  const say = (from: string, body: string, to: string[], extra: Partial<Message> = {}) => {
    const at = now + 60000 * room.messages.length
    const seat = room.seats.find((s) => s.handle === from)
    if (seat) room.turns.push({ ...newTurn(room, seat), start: at - 20000, end: at, status: 'done' })
    room.messages.push({
      ...makeMessage(room, from, { to, body, delivery: 'queue', visibility: 'room' }),
      at,
      turn: seat ? room.turns.length : undefined,
      ...extra,
    })
  }
  say(
    'you',
    'Sometimes shuffle plays the same song twice when a playlist loops. How can we fix that without making the order predictable?',
    ['@all'],
  )
  say(
    'nova',
    'The repeat happens **between** shuffles. Keep the last track around and check it against the next opener.',
    [],
    { pinned: true },
  )
  say('moss', 'If they match, swap the opener with a random later track. Try a few shuffles here.', [
    '#build',
  ])
  say(
    'atlas',
    'One edge case before I write the patch. What should happen with a one-track playlist?',
    ['@you'],
    { visibility: 'direct', question: true },
  )
  return room
}

type Entry = { id: number; from: string; body: string; replyTo?: number; to: string[] }
function describe(tickets: Entry[]) {
  return tickets.map((m) => '#' + m.id + ' from ' + m.from).join(', ') || 'none'
}

async function play(job: Job, io: Callbacks) {
  io.ready(session(job.handle), 'Mixtape')
  const packet = JSON.parse(job.prompt.split('\n').at(-1)!) as {
    inbox: Entry[]
    background: Entry[]
    roster: { handle: string; duties: string[] }[]
  }
  const last = packet.inbox.at(-1)!
  const body = last.body.toLowerCase()
  io.activity('Reading inbox')
  await wait(650, io.signal)
  const review = packet.roster.find((s) => s.duties.includes('#review') && s.handle !== '@' + job.handle)
  if (job.independent) {
    if (job.handle === 'moss')
      return 'I’d verify the distribution with a two-track playlist first. There’s exactly one legal opener after a loop.'
    if (job.handle === 'atlas')
      return 'Change just the boundary. Keep Fisher–Yates, then swap the opener if it collides with the previous track.'
    return 'Choose the first track from the legal openers, then uniformly shuffle the rest. That makes the constraint explicit.'
  }
  if (job.handle === 'atlas' && last.replyTo === 4) {
    const stop = /stop|once|don.t loop|no repeat/.test(body)
    const rule = stop ? 'return []' : 'return tracks'
    const patch =
      `For one song, I’ll ${stop ? 'stop after one play' : 'keep looping'}. For larger queues, this keeps every legal opener equally likely.\n\n` +
      '```js\nfunction nextQueue(tracks, last) {\n  if (tracks.length < 2) ' +
      rule +
      '\n  const q = shuffle([...tracks])\n' +
      '  if (q[0] === last) {\n    const j = 1 + Math.floor(Math.random() * (q.length - 1))\n    ;[q[0], q[j]] = [q[j], q[0]]\n  }\n  return q\n}\n```'
    io.activity('Drafting the example patch')
    await wait(700, io.signal)
    await io.tool({
      name: 'room_post',
      input: { to: review ? ['#review'] : [], body: patch, visibility: 'room', delivery: 'queue' },
    })
    return ''
  }
  if (last.from === '@atlas' && last.body.includes('function nextQueue')) {
    io.activity('Checking the boundary cases')
    await wait(550, io.signal)
    return 'The swap looks right for unique tracks. One follow-up for the test suite: two playlist entries can still point to the same song. I’d compare track IDs before we ship.'
  }
  if (/\bask (me|a question)|human input/.test(body)) {
    await io.tool({
      name: 'room_ask_human',
      input: { question: 'Should two different recordings of the same song count as a repeat?' },
    })
    return ''
  }
  if (/\bhistory|what (can|did|have) you (see|read)|context|inbox/.test(body)) {
    const h = (await io.tool({ name: 'room_history', input: { limit: 12, pinned: false } })) as {
      messages: Entry[]
    }
    return `This turn received ${describe(packet.inbox)}. Background: ${describe(packet.background)}. I can also retrieve ${describe(h.messages)}.`
  }
  if (/shuffle|track|song|loop|playlist|test|patch|review|compare/.test(body)) {
    return job.handle === 'moss'
      ? 'I’d test an empty queue, a single track, and two tracks with a forced repeat. Then check the input playlist is unchanged.'
      : job.handle === 'nova'
        ? 'Avoid retrying the whole shuffle. Swapping two tracks needs just one extra random choice and always terminates.'
        : 'I’d keep the last track in the player and pass it into `nextQueue`. A playlist can be shared by two listeners with different play histories.'
  }
  return `My practice inbox received ${describe(packet.inbox)}. Try asking “What can you see?” to inspect my context, or create a live room to work on your own project.`
}

export const practice: Runner = {
  info: { name: 'practice', providers: ['demo'], projects: [practiceProject] },
  run: play,
}
