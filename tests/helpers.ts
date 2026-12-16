import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import type { TestContext } from 'node:test'
import type { Callbacks, Job, Runner } from '../src/runner.ts'
import type { Action, SeatInput } from '../src/schema.ts'
import { action } from '../src/schema.ts'
import { Ledger } from '../src/ledger.ts'
import { Engine } from '../src/engine.ts'

export async function temp(t: TestContext) {
  const dir = await mkdtemp(join(tmpdir(), 'dugout-test-'))
  t.after(async () => rm(dir, { recursive: true, force: true, maxRetries: 5 }))
  return dir
}
export async function until(f: () => unknown, timeout = 5000) {
  const start = Date.now()
  while (!f()) {
    if (Date.now() - start > timeout) throw new Error('Timed out waiting for ' + f.toString())
    await delay(8)
  }
}
export const seat = (handle: string, extra: Partial<SeatInput> = {}): SeatInput => ({
  handle,
  host: 'local',
  provider: 'codex',
  workspace: { path: 'project', mode: 'worktree' },
  ...extra,
})
export const host = {
  name: 'local',
  projects: [{ path: 'project', git: true }],
  providers: ['codex' as const],
}

export function table(
  t: TestContext,
  participants: SeatInput[] = [seat('red'), seat('blue')],
  run?: Runner['run'],
) {
  const ledger = new Ledger()
  const engine = new Engine(ledger)
  const jobs: Job[] = []
  const calls: Callbacks[] = []
  engine.register({
    info: host,
    run: async (job, io) => {
      jobs.push(job)
      calls.push(io)
      io.ready(job.session || job.handle + '-original', '/tmp/room')
      return run ? run(job, io) : 'Done'
    },
  })
  t.after(() => engine.close())
  const id = engine.execute('', action.parse({ type: 'create', name: 'Design', seats: participants }))
  const room = engine.room(id)
  const act = (command: Action) => engine.execute(id, action.parse(command))
  const post = (
    body: string,
    to = ['@all'],
    overrides: Partial<Extract<Action, { type: 'post' }>> = {},
  ) => act({ type: 'post', body, to, ...overrides })
  const done = (expected: number) => until(() => room.turns.length >= expected && !engine.running.size)
  return { room, id, engine, jobs, calls, act, post, done }
}
