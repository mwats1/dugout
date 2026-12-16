import assert from 'node:assert/strict'
import { test } from 'node:test'
import { randomUUID } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { realpath } from 'node:fs/promises'
import { localHost } from '../src/host/local.ts'
import { modelCatalog } from '../src/host/models.ts'
import { openBridge } from '../src/host/bridge.ts'
import type { Callbacks, Job } from '../src/runner.ts'
import { temp } from './helpers.ts'

const binary = (name: string) => ({
  file: process.execPath,
  args: [fileURLToPath(new URL('./fixtures/provider.ts', import.meta.url)), name],
})

for (const provider of ['codex', 'claude', 'agy'] as const) {
  test(
    provider + ' starts, connects to MCP, asks permission and resumes the exact session',
    { timeout: 30000 },
    async (t) => {
      const home = await realpath(await temp(t))
      const host = localHost('local', home, [{ path: home, git: false }], {
        [provider]: binary(provider),
      })
      const job: Job = {
        room: randomUUID(),
        handle: 'alpha',
        provider,
        model: 'sample-model',
        prompt: 'Start',
        independent: false,
        workspace: { path: home, mode: 'folder' },
      }
      const seen: string[] = [],
        previews: string[] = [],
        events: string[] = []
      let permissions = 0
      const io: Callbacks = {
        signal: t.signal,
        activity: (e) => events.push(e),
        preview: (s) => previews.push(s),
        ready: (session, path) => {
          seen.push(session)
          assert.equal(path, home)
        },
        permission: async (title, detail) => {
          assert.ok(title && detail)
          permissions++
          return true
        },
        tool: async (request) => {
          if (request.name === 'room_roster') return [{ handle: '@alpha' }]
          if (request.name === 'room_history') {
            assert.ok(request.input.pinned)
            assert.equal(request.input.limit, 12)
            return { messages: [{ body: 'test' }] }
          }
          if (request.name === 'room_post') {
            assert.deepEqual(request.input.to, ['#review'])
            assert.equal(request.input.delivery, 'queue')
            assert.equal(request.input.visibility, 'room')
          }
          return { id: 17 }
        },
      }
      const first = await host.run(job, io)
      const second = await host.run({ ...job, session: seen[0], prompt: 'Try again' }, io)
      assert.equal(first, second)
      assert.match(first, /complete$/)
      assert.doesNotMatch(first, /prior reply/)
      assert.deepEqual(seen, ['test-' + provider, 'test-' + provider])
      assert.ok(previews.includes('Public update'))
      assert.ok(!previews.join('').includes('private reasoning'))
      assert.equal(permissions, 2)
      assert.equal(events.filter((s) => s === 'room_post').length, 2)
    },
  )
}

test('model discovery keeps only distinct visible names and IDs and coalesces repeated requests', async () => {
  const catalog = (name: string) => ({
    file: process.execPath,
    args: [fileURLToPath(new URL('./fixtures/catalog.ts', import.meta.url)), name],
  })
  const list = modelCatalog({ codex: catalog('codex'), claude: catalog('claude'), agy: catalog('agy') })
  const [codex, claude, agy, again] = await Promise.all([
    list('codex'),
    list('claude'),
    list('agy'),
    list('codex'),
  ])
  assert.deepEqual(codex, [{ id: 'spruce-1', label: 'Spruce One' }])
  assert.deepEqual(claude, [{ id: 'maple-2', label: 'Maple Two' }])
  assert.deepEqual(agy, [{ id: 'lunar-high', label: 'Lunar (High)' }])
  assert.equal(again, codex)
  assert.deepEqual(await modelCatalog({})('codex'), [])
})

test('a stopped turn loses access to its private tool bridge', async () => {
  const controller = new AbortController()
  const bridge = await openBridge({
    signal: controller.signal,
    tool: async () => [],
    ready() {},
    permission: async () => false,
    activity() {},
    preview() {},
  })
  const { DUGOUT_TOKEN: key, DUGOUT_PORT: port } = bridge.config.env
  const call = (token: string) =>
    fetch('http://127.0.0.1:' + port, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
      body: JSON.stringify({ name: 'room_roster', input: {} }),
    })
  try {
    assert.equal((await call('wrong')).status, 403)
    assert.equal((await call(key)).status, 200)
    controller.abort()
    assert.equal((await call(key)).status, 403)
  } finally {
    bridge.close()
  }
})
