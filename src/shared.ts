/** The room is the unit of collaboration. Handles and local sequence numbers never change. */
export const providers = ['codex', 'claude', 'agy', 'demo'] as const
export type Provider = (typeof providers)[number]
export const providerNames: Record<Provider, string> = {
  codex: 'Codex',
  claude: 'Claude Code',
  agy: 'Antigravity',
  demo: 'Practice',
}
export const AUTO_PAUSE = 12

export type ModelChoice = { id: string; label: string }
export type Project = { path: string; git: boolean; branch?: string }
export type Changes = {
  cwd: string
  branch?: string
  head?: string
  status: string[]
  diff: string
  truncated: boolean
}
export type Workspace = { path: string; mode: 'worktree' | 'folder' }
export type Host = {
  name: string
  providers: Provider[]
  projects: Project[]
}

export type Seat = {
  handle: string
  provider: Provider
  model: string
  host: string
  workspace: Workspace
  duties: string[]
  context: 'addressed' | 'room' | 'pins'
  paused: boolean
  benched?: boolean
  dismissed?: number[]
  joinedAfter: number
  seed: number[]
  /** A failed resume must never silently change this ID. */
  session?: string
  cwd?: string
  error?: string
}

export type Post = {
  body: string
  to: string[]
  visibility: 'room' | 'direct' | 'independent'
  delivery: 'queue' | 'interrupt'
  replyTo?: number
}
export type Message = Post & {
  id: number
  at: number
  from: string
  /** Resolved at send time, even for @all and #duties. */
  recipients: string[]
  question?: boolean
  answer?: number
  pinned?: boolean
  turn?: number
}
export type Packet = { inbox: number[]; background: number[] }
export type Turn = Packet & {
  id: number
  handle: string
  start: number
  through: number
  end?: number
  status: 'active' | 'done' | 'stopped' | 'failed'
  error?: string
  history: number[]
  activity: string[]
}

export type Room = {
  id: string
  name: string
  created: number
  practice: boolean
  paused: boolean
  archived: boolean
  turnsSinceHuman: number
  seats: Seat[]
  messages: Message[]
  turns: Turn[]
}

export type Permission = {
  id: string
  handle: string
  title: string
  detail: string
}
export type Live = { handle: string; status: string; preview: string; stopping?: boolean }
export type RoomSummary = Pick<Room, 'id' | 'name' | 'created' | 'archived' | 'paused' | 'practice'> & {
  active: number
  attention: number
  last: number
  count: number
}
export type Snapshot = {
  rooms: RoomSummary[]
  room: Room | null
  hosts: Host[]
  live: Live[]
  permissions: Permission[]
}

export function allowed(seat: Seat, m: Message) {
  if (m.from === seat.handle) return true
  if (m.id <= seat.joinedAfter) return seat.seed.includes(m.id)
  return m.visibility === 'room' || m.recipients.includes(seat.handle)
}

/** "Who can read this?" and "Who owes a turn?" are intentionally different questions. */
export function delivered(room: Room, seat: Seat) {
  const seen = new Set<number>()
  const acted = new Set<number>()
  for (const t of room.turns) {
    if (t.handle !== seat.handle) continue
    t.history.forEach((id) => seen.add(id))
    if (t.status === 'failed') continue
    t.inbox.forEach((id) => {
      acted.add(id)
      seen.add(id)
    })
    t.background.forEach((id) => seen.add(id))
  }
  return { seen, acted }
}

export function mailbox(room: Room, seat: Seat) {
  const { seen, acted } = delivered(room, seat)
  const pending: number[] = [],
    context: number[] = []
  for (const m of room.messages) {
    if (m.from === seat.handle || seat.dismissed?.includes(m.id) || !allowed(seat, m)) continue
    if (m.recipients.includes(seat.handle) && !acted.has(m.id)) pending.push(m.id)
    else if (
      !seen.has(m.id) &&
      (m.id <= seat.joinedAfter || seat.context === 'room' || (seat.context === 'pins' && m.pinned))
    ) {
      context.push(m.id)
    }
  }
  return { pending, context, seen, acted }
}

/** Send whole messages. Overflow remains available to later turns or room_history. */
export function nextPacket(room: Room, seat: Seat): Packet {
  const { pending, context, seen } = mailbox(room, seat)
  const inbox: number[] = []
  const background: number[] = []
  let budget = 48000
  for (const id of pending) {
    const m = room.messages[id - 1]
    if (
      inbox.length &&
      (m.visibility !== room.messages[inbox[0] - 1].visibility || m.body.length > budget)
    )
      break
    inbox.push(id)
    budget -= m.body.length
    if (m.visibility === 'independent') break
  }
  const blind = inbox.length && room.messages[inbox[0] - 1].visibility === 'independent'
  // A reply can bring its visible parent along, even for an addressed-only seat.
  // A link never grants new access to a direct or pre-join message.
  for (const id of inbox) {
    const parent = room.messages[id - 1].replyTo
    if (!parent || seen.has(parent) || context.includes(parent) || pending.includes(parent)) continue
    const source = room.messages[parent - 1]
    if (source && source.from !== seat.handle && allowed(seat, source)) context.push(parent)
  }
  for (const id of context.reverse()) {
    if (blind && id >= inbox[0]) continue
    const size = room.messages[id - 1].body.length
    if (size > budget) continue
    budget -= size
    background.unshift(id)
  }
  return { inbox, background: background.sort((a, b) => a - b) }
}

export function lineup(room: Room) {
  return room.seats.filter((s) => !s.benched)
}

export function addresses(room: Room) {
  const active = lineup(room)
  return [
    '@all',
    ...active.map((s) => '@' + s.handle),
    ...new Set(active.flatMap((s) => s.duties.map((d) => '#' + d))),
  ]
}

export function suggestHandle(name: string, taken: string[]) {
  const base =
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .slice(0, 24)
      .replace(/^-|-$/g, '') || 'agent'
  let candidate = base
  let suffix = 2
  while (['all', 'you', ...taken].includes(candidate)) candidate = base + '-' + suffix++
  return candidate
}

export function displayName(handle: string) {
  return handle === 'you' ? 'You' : handle.charAt(0).toUpperCase() + handle.slice(1)
}
