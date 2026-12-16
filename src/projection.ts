import type { Message, Room, Seat, Turn } from './shared.ts'

type Event =
  | { kind: 'create'; room: Room }
  | { kind: 'settings'; patch: Partial<Pick<Room, 'name' | 'paused' | 'archived' | 'turnsSinceHuman'>> }
  | { kind: 'join'; seat: Seat }
  | { kind: 'seat'; handle: string; patch: Partial<Seat> }
  | { kind: 'post'; message: Message }
  | { kind: 'mark'; id: number; patch: Pick<Message, 'pinned' | 'answer'> }
  | { kind: 'start'; turn: Turn }
  | { kind: 'turn'; id: number; patch: Partial<Turn> }

function apply(room: Room, e: Exclude<Event, { kind: 'create' }>) {
  switch (e.kind) {
    case 'settings':
      Object.assign(room, e.patch)
      break
    case 'post':
      room.messages.push(e.message)
      break
    case 'mark':
      Object.assign(room.messages[e.id - 1], e.patch)
      break
    case 'join':
      room.seats.push(e.seat)
      break
    case 'seat':
      Object.assign(
        room.seats.find((s) => s.handle === e.handle)!,
        e.patch,
      )
      break
    case 'start':
      room.turns.push(e.turn)
      room.turnsSinceHuman++
      break
    case 'turn':
      Object.assign(room.turns[e.id - 1], e.patch)
      break
  }
}

/** Replayable room state used by the server and the standalone practice build. */
export class Projection {
  rooms = new Map<string, Room>()
  changed: () => void = () => {}
  recover() {
    // A process can disappear after a tool has already written a file. Never auto-retry.
    for (const room of this.rooms.values()) {
      for (const t of room.turns.filter((t) => t.status === 'active')) {
        const error = 'The server restarted during this turn. Check the workspace before retrying.'
        this.commit(
          room.id,
          { kind: 'turn', id: t.id, patch: { status: 'failed', end: Date.now(), error } },
          { kind: 'seat', handle: t.handle, patch: { paused: true, error } },
        )
      }
    }
  }
  protected replay(id: string, events: Event[]) {
    for (const e of events) {
      if (e.kind === 'create') this.rooms.set(id, e.room)
      else apply(this.rooms.get(id)!, e)
    }
  }
  commit(id: string, ...events: Event[]) {
    // JSON round-trip keeps the live projection identical to replay, even for optional fields.
    const json = JSON.stringify(events)
    this.append(id, json)
    this.replay(id, JSON.parse(json))
    this.changed()
  }
  protected append(_id: string, _events: string) {}
  close() {}
}
