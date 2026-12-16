import { DatabaseSync } from 'node:sqlite'
import { Projection } from './projection.ts'

/** One SQLite row per atomic change, including a reply and its delivery receipt.
 * The projection is entirely rebuildable. Transient previews never enter the log. */
export class Ledger extends Projection {
  db: DatabaseSync
  constructor(file = ':memory:') {
    super()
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
    } catch (error) {
      this.db.close()
      if (error instanceof Error && /locked|busy/i.test(error.message))
        throw new Error(
          'This data directory is in use. Close the other Dugout server or set DUGOUT_HOME.',
        )
      throw error
    }
    for (const row of this.db.prepare('SELECT room,events FROM ledger ORDER BY seq').iterate()) {
      this.replay(String(row.room), JSON.parse(String(row.events)))
    }
    this.recover()
  }
  protected append(id: string, events: string) {
    this.db.prepare('INSERT INTO ledger(room, events) VALUES(?, ?)').run(id, events)
  }
  close() {
    this.db.close()
  }
}
