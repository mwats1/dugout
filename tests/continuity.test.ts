import { test } from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { realpath } from 'node:fs/promises'
import { Ledger } from '../src/ledger.ts'
import { serve } from '../src/server.ts'
import { localHost } from '../src/host/local.ts'
import { action, roomTool } from '../src/schema.ts'
import { mailbox } from '../src/shared.ts'
import { completing, leadingAddresses } from '../web/address.ts'
import { seat, table, temp, until } from './helpers.ts'

test('leading mentions route, pasted discussions and code do not', () => {
  assert.deepEqual(leadingAddresses('  @red, #build @RED: Can you check @blue’s work?'), [
    '@red',
    '#build',
  ])
  assert.deepEqual(leadingAddresses('Compare these:\n@red first ran tests…\n@blue found…'), [])
  assert.deepEqual(leadingAddresses('> @red #review'), [])
  assert.deepEqual(leadingAddresses('```ts\n@red\n```'), [])
  assert.equal(completing('@red #re', 8), '#re')
  assert.equal(completing('text @re', 8), undefined)
})

test('public and direct requests never collapse into one reply, even while paused', async (t) => {
  const { room, act, post, done, jobs } = table(t, [seat('red'), seat('blue')])
  act({ type: 'pause', value: true })
  post('For you only', ['@red'], { visibility: 'direct' })
  post('For everyone', ['@red'])
  post('Another public request', ['@red'])
  act({ type: 'pause', value: false })
  await done(2)
  assert.deepEqual(
    room.turns.map((t) => t.inbox),
    [[1], [2, 3]],
  )
  assert.deepEqual(
    room.messages.slice(3).map((m) => m.visibility),
    ['direct', 'room'],
  )
  assert.doesNotMatch(jobs[1].prompt, /For you only/)
  assert.ok(!mailbox(room, room.seats[1]).pending.length)
})

test('reply references carry visible source material without breaching join boundaries', async (t) => {
  const { room, act, post, done, jobs } = table(t, [seat('red')])
  post('Background context', [])
  act({ type: 'join', seat: seat('blue', { seed: 'none' }) })
  post('Explain this', ['@all'], { replyTo: 1 })
  await done(2)
  assert.deepEqual(
    room.turns.map((t) => t.background),
    [[1], []],
  )
  assert.doesNotMatch(jobs[1].prompt, /Background context/)
})

test('a paused agent cannot pull new mail using room_history mid-turn', async (t) => {
  const wait = Promise.withResolvers<void>()
  const { room, calls, act, post, done } = table(t, [seat('red')], async () => {
    await wait.promise
    return 'OK'
  })
  post('Original')
  await until(() => calls.length)
  act({ type: 'pause', value: true })
  post('Hold this')
  try {
    const read = await calls[0].tool(roomTool.parse({ name: 'room_history', input: {} }))
    assert.doesNotMatch(JSON.stringify(read), /Hold this/)
  } finally {
    wait.resolve()
  }
  await done(1)
  assert.deepEqual(mailbox(room, room.seats[0]).pending, [2])
})

test('a second process cannot maintain a stale projection of an active ledger', async (t) => {
  const file = join(await temp(t), 'rooms.sqlite')
  const a = new Ledger(file)
  try {
    assert.throws(() => new Ledger(file), /directory is in use/)
  } finally {
    a.close()
  }
  new Ledger(file).close()
})

test('a project attached via the UI survives a restart without exposing unrelated paths', async (t) => {
  const home = await temp(t)
  const project = await realpath(await temp(t))
  const app = await serve({
    home,
    local: localHost('local', home, [], { codex: { file: 'unused', args: [] } }),
    port: 0,
    seed: false,
  })
  try {
    const res = await fetch(app.url + '/api/action', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + app.token },
      body: JSON.stringify({ type: 'project', path: project }),
    })
    assert.ok(res.ok)
    app.engine.execute(
      '',
      action.parse({
        type: 'create',
        name: 'Recall',
        seats: [seat('red', { workspace: { path: project, mode: 'folder' } })],
      }),
    )
  } finally {
    await app.close()
  }
  const next = await serve({ home, local: localHost('local', home, [], {}), port: 0, seed: false })
  try {
    assert.deepEqual(
      next.engine.hosts.get('local')?.info.projects.map((p) => p.path),
      [project],
    )
    assert.notEqual(next.token, app.token)
  } finally {
    await next.close()
  }
})

test('an unresponsive worker cannot overlap the interrupted writer or leave shutdown hanging', async (t) => {
  const end = Promise.withResolvers<string>()
  const { room, engine, post, calls, done } = table(t, [seat('red')], async () => end.promise)
  engine.cancellationMs = 30
  post('write')
  await until(() => calls.length === 1)
  post('stop the edit', ['@red'], { delivery: 'interrupt' })
  await done(1)
  assert.match(room.seats[0].error!, /unconfirmed/)
  assert.ok(room.seats[0].paused)
  assert.deepEqual(mailbox(room, room.seats[0]).pending, [1, 2])
  assert.equal(calls.length, 1)
  await assert.rejects(
    calls[0].tool({ name: 'room_ask_human', input: { question: 'late callback' } }),
    /turn ended/,
  )
  end.resolve('Discard this stale reply')
  assert.equal(room.messages.length, 2)
})

test('a stalled startup leaves mail available for manual recovery', async (t) => {
  const { room, engine, post, done } = table(t, [seat('red')])
  engine.startupMs = 20
  engine.hosts.get('local')!.run = async (_job, io) =>
    new Promise((resolve) => {
      io.signal.addEventListener('abort', () => resolve('stale text'))
    })
  post('Inspect')
  await done(1)
  assert.equal(room.turns[0].status, 'failed')
  assert.match(room.seats[0].error!, /did not confirm/)
  assert.deepEqual(mailbox(room, room.seats[0]).pending, [1])
})

test('benching stops new routing without changing a session, dismissals stay reversible', async (t) => {
  const { room, act, post, done, jobs } = table(t, [seat('red', { duties: ['build'] }), seat('blue')])
  post('First', ['@red'])
  await done(1)
  act({ type: 'seat', handle: 'red', paused: true })
  post('Old request', ['#build'])
  act({ type: 'bench', handle: 'red', value: true })
  assert.throws(() => post('Miss', ['#build']), /matches/)
  assert.throws(() => post('Miss', ['@red']), /matches/)
  post('Just the lineup')
  await done(2)
  assert.equal(jobs[1].handle, 'blue')
  act({ type: 'bench', handle: 'red', value: false })
  assert.deepEqual(mailbox(room, room.seats[0]).pending, [3])
  act({ type: 'dismiss', id: 3, handle: 'red', value: true })
  assert.deepEqual(mailbox(room, room.seats[0]).pending, [])
  assert.equal(room.messages[2].body, 'Old request')
  act({ type: 'dismiss', id: 3, handle: 'red', value: false })
  act({ type: 'seat', handle: 'red', paused: false })
  await done(3)
  assert.equal(jobs[2].session, 'red-original')
  assert.deepEqual(room.turns[2].inbox, [3])
})
