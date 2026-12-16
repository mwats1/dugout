import { DatabaseSync } from 'node:sqlite'
import type { Message, Room, Seat, Turn } from './shared.ts'

type Event =
  | { kind: 'create'; room: Room }
  | { kind: 'settings'; patch: Partial<Pick<Room,'name'|'paused'|'archived'|'turnsSinceHuman'>> }
  | { kind: 'join'; seat: Seat }
  | { kind: 'seat'; handle: string; patch: Partial<Seat> }
  | { kind: 'post'; message: Message }
  | { kind: 'mark'; id: number; patch: Pick<Message,'pinned'|'answer'> }
  | { kind: 'start'; turn: Turn }
  | { kind: 'turn'; id: number; patch: Partial<Turn> }

function apply(room: Room, e: Exclude<Event, { kind:'create' }>) {
  switch(e.kind) {
    case 'settings': Object.assign(room,e.patch); break
    case 'post': room.messages.push(e.message); break
    case 'mark': Object.assign(room.messages[e.id-1],e.patch); break
    case 'join': room.seats.push(e.seat); break
    case 'seat': Object.assign(room.seats.find(s=>s.handle===e.handle)!,e.patch); break
    case 'start': room.turns.push(e.turn); room.turnsSinceHuman++; break
    case 'turn': Object.assign(room.turns[e.id-1],e.patch); break
  }
}

/** One SQLite row per atomic change, including a reply and its delivery receipt.
 * The projection is entirely rebuildable. Transient previews never enter the log. */
export class Ledger {
  db: DatabaseSync
  rooms = new Map<string, Room>()
  changed: () => void = () => {}
  constructor(file = ':memory:') {
    this.db = new DatabaseSync(file)
    // Exactly one in-memory projection can allocate room sequence numbers at a time.
    try {
      this.db.exec(`PRAGMA locking_mode = EXCLUSIVE;
        PRAGMA journal_mode = WAL;
        CREATE TABLE IF NOT EXISTS ledger (
          seq INTEGER PRIMARY KEY, room TEXT NOT NULL, events TEXT NOT NULL CHECK(json_valid(events))
        ) STRICT;
        BEGIN EXCLUSIVE;
        COMMIT;`)
    } catch(error) {
      this.db.close()
      if(error instanceof Error && /locked|busy/i.test(error.message))
        throw new Error('This data directory is in use. Close the other Dugout server or set DUGOUT_HOME.')
      throw error
    }
    for (const row of this.db.prepare('SELECT room,events FROM ledger ORDER BY seq').iterate()) {
      this.replay(String(row.room), JSON.parse(String(row.events)))
    }
    // A process can disappear after a tool has already written a file. Never auto-retry.
    for (const room of this.rooms.values()) {
      for (const t of room.turns.filter(t=>t.status==='active')) {
        const error = 'The server restarted during this turn. Check the workspace before retrying.'
        this.commit(room.id,
          { kind:'turn', id:t.id, patch:{ status:'failed', end:Date.now(), error } },
          { kind:'seat', handle:t.handle, patch:{ paused:true, error } })
      }
    }
  }
  private replay(id: string, events: Event[]) {
    for (const e of events) {
      if (e.kind === 'create') this.rooms.set(id, e.room)
      else apply(this.rooms.get(id)!, e)
    }
  }
  commit(id: string, ...events: Event[]) {
    // JSON round-trip keeps the live projection identical to replay, even for optional fields.
    const json = JSON.stringify(events)
    this.db.prepare('INSERT INTO ledger(room, events) VALUES(?, ?)').run(id, json)
    this.replay(id, JSON.parse(json))
    this.changed()
  }
  close() { this.db.close() }
}
