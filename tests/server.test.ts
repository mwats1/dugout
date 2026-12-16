import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { execFile, fork } from 'node:child_process'
import { once } from 'node:events'
import { readFile, realpath, writeFile } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { WebSocket } from 'ws'
import { serve } from '../src/server.ts'
import { action } from '../src/schema.ts'
import { Workspaces, projectAt } from '../src/host/workspace.ts'
import { pair } from '../src/host/link.ts'
import { host, seat, temp, until } from './helpers.ts'

async function server(t: TestContext) {
  let app: Awaited<ReturnType<typeof serve>>
  t.after(() => app?.close())
  const home = await temp(t)
  app = await serve({
    port: 0,
    home,
    local: {
      info: { ...host, projects: [...host.projects] },
      run: async (job, io) => {
        io.ready(job.session || 'local-session', 'project')
        return 'I got the handoff'
      },
    },
  })
  const headers = { Authorization: 'Bearer ' + app.token, 'Content-Type': 'application/json' }
  return { ...app, home, headers }
}

test('loopback control requires a key, rejects foreign origins and validates input', async (t) => {
  const { url, headers, engine } = await server(t)
  const api = url + '/api/snapshot'
  assert.equal((await fetch(api)).status, 401)
  assert.equal(
    (await fetch(api, { headers: { ...headers, Origin: 'https://example.org' } })).status,
    403,
  )
  const response = await fetch(api, { headers })
  assert.equal(response.status, 200)
  const room = engine.snapshot().room!
  assert.equal((await response.json()).room.id, room.id)
  assert.equal((await fetch(url + '/package.json')).status, 404)
  assert.equal(
    (
      await fetch(url + '/api/action?room=' + room.id, {
        headers,
        method: 'POST',
        body: JSON.stringify({
          type: 'post',
          to: ['@moss'],
          body: 'x'.repeat(32001),
        }),
      })
    ).status,
    400,
  )
  assert.equal(room.messages.length, 4)
  assert.equal(
    (
      await fetch(url + '/api/action?room=' + room.id, {
        headers,
        method: 'POST',
        body: JSON.stringify({
          type: 'post',
          to: [],
          body: 'note',
          from: 'atlas',
          recipients: ['moss'],
        }),
      })
    ).status,
    200,
  )
  assert.equal(room.messages.at(-1)?.from, 'you')
  assert.deepEqual(room.messages.at(-1)?.recipients, [])
})

test(
  'a linked worker in a second process can hand off, resume and cancel without hub credentials',
  { timeout: 15000 },
  async (t) => {
    const { url, engine, home, headers } = await server(t)
    const origin = url.replace('http:', 'ws:')
    const token = pair(home, 'spare')
    const bad = new WebSocket(origin + '/host/other', { headers: { Authorization: 'Bearer ' + token } })
    const [error] = await once(bad, 'error')
    assert.match(error.message, /403/)
    const worker = fork(new URL('./fixtures/worker.ts', import.meta.url), [origin], {
      env: { ...process.env, DUGOUT_HOST_TOKEN: token },
    })
    t.after(() => {
      if (worker.exitCode === null) worker.kill()
    })
    const [ready] = await once(worker, 'message')
    assert.equal(ready, 'ready')
    const catalog = await fetch(url + '/api/action', {
      method: 'POST',
      headers,
      body: JSON.stringify({ type: 'models', host: 'spare', provider: 'agy' }),
    })
    assert.deepEqual((await catalog.json()).models, [{ id: 'vendor-1', label: 'Sample on spare' }])
    const unsupported = await fetch(url + '/api/action', {
      method: 'POST',
      headers,
      body: JSON.stringify({ type: 'models', host: 'spare', provider: 'codex' }),
    })
    assert.equal(unsupported.status, 400)
    assert.equal(engine.running.size, 0)
    const id = engine.execute(
      '',
      action.parse({
        type: 'create',
        name: 'Across hosts',
        seats: [
          seat('red'),
          seat('blue', {
            host: 'spare',
            provider: 'agy',
            workspace: { path: 'sample', mode: 'folder' },
          }),
        ],
      }),
    )
    const room = engine.room(id)
    const post = (body: string) =>
      engine.execute(id, action.parse({ type: 'post', to: ['@blue'], body }))
    post('First')
    await until(() => engine.snapshot(id).permissions.length)
    const request = engine.snapshot(id).permissions[0]
    assert.equal(request.handle, 'blue')
    engine.execute(id, { type: 'permission', id: request.id, allow: true })
    await until(() => room.messages.length === 3)
    assert.equal(room.messages[1].from, 'blue')
    assert.equal(room.messages[2].body, 'I got the handoff')
    const review = await fetch(url + '/api/action?room=' + id, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        type: 'inspect',
        host: 'spare',
        path: 'not-a-workspace',
      }),
    })
    const { changes } = await review.json()
    assert.equal(changes.cwd, 'sample')
    assert.equal(changes.diff, '+example')
    post('Second')
    await until(() => room.messages.length === 5)
    assert.equal(room.messages[4].body, 'Follow-up in remote-session')
    post('Block')
    await until(() => engine.snapshot(id).live[0]?.status === 'Reading project')
    engine.execute(id, { type: 'stop', handle: 'blue' })
    await until(() => room.turns.at(-1)?.status === 'stopped')
    assert.ok(!room.messages.find((m) => m.body === 'discard'))
    worker.send('stop')
    await once(worker, 'exit')
    await until(() => !engine.hosts.has('spare'))
    post('Offline message')
    assert.equal(engine.running.size, 0)
    assert.equal(room.seats[1].session, 'remote-session')
  },
)

test('two participants share one lazy Git worktree, preserve uncommitted edits and reopen it', async (t) => {
  const repo = await realpath(await temp(t))
  const home = await temp(t)
  const git = (...args: string[]) =>
    promisify(execFile)('git', ['-C', repo, ...args], { windowsHide: true })
  await git('init', '-b', 'main')
  await writeFile(join(repo, 'hello.txt'), 'committed')
  await git('add', 'hello.txt')
  await git(
    '-c',
    'user.name=Test',
    '-c',
    'user.email=test@example.invalid',
    '-c',
    'commit.gpgsign=false',
    'commit',
    '-m',
    'Base',
  )
  await writeFile(join(repo, 'hello.txt'), 'dirty')
  const project = await projectAt(repo)
  assert.ok(project.git)
  const manager = new Workspaces(home, [project])
  const id = randomUUID()
  const config = { path: repo, mode: 'worktree' as const }
  const [a, b] = await Promise.all([manager.open(id, config), manager.open(id, config)])
  assert.equal(a, b)
  assert.notEqual(a, repo)
  assert.equal(await readFile(join(a, 'hello.txt'), 'utf8'), 'committed')
  assert.equal(await readFile(join(repo, 'hello.txt'), 'utf8'), 'dirty')
  await writeFile(join(b, 'collaboration.txt'), 'local changes')
  await writeFile(join(a, 'hello.txt'), 'tracked changes')
  const preview = await manager.inspect(id, config)
  assert.match(preview.diff, /\+tracked changes/)
  assert.doesNotMatch(preview.diff, /local changes/)
  assert.ok(preview.status.includes('?? collaboration.txt'))
  assert.ok(preview.status.includes(' M hello.txt'))
  assert.equal(preview.truncated, false)
  await assert.rejects(manager.inspect(randomUUID(), config), /no longer on disk/)
  const reopened = await new Workspaces(home, [project]).open(id, config)
  assert.equal(await readFile(join(reopened, 'collaboration.txt'), 'utf8'), 'local changes')
  assert.equal((await git('branch', '--show-current')).stdout.trim(), 'main')
  assert.equal(await manager.open(randomUUID(), { path: repo, mode: 'folder' }), repo)
  await assert.rejects(manager.open(id, { path: home, mode: 'folder' }), /not registered/)
  await assert.rejects(manager.open('not-a-room', config), /Invalid room/)
})
