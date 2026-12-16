/**
 * Opt in with npm run test:native. Use the actual CLI processes and their own
 * session stores with a local, scripted model. This file runs in its own process.
 */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { randomUUID } from 'node:crypto'
import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Engine } from '../../src/engine.ts'
import { Ledger } from '../../src/ledger.ts'
import { action } from '../../src/schema.ts'
import { installed, localHost } from '../../src/host/local.ts'
import { until } from '../helpers.ts'
import { serveModel, type Client } from './responder.ts'

async function isolate(home: string, url: string) {
  // Inherit executable discovery and OS essentials only. Keep credentials,
  // parent session variables and user configuration out of this test.
  const allowed = new Set([
    'PATH',
    'SYSTEMROOT',
    'WINDIR',
    'SYSTEMDRIVE',
    'TEMP',
    'TMP',
    'COMSPEC',
    'PATHEXT',
    'NUMBER_OF_PROCESSORS',
    'PROCESSOR_ARCHITECTURE',
    'PROGRAMDATA',
    'PROGRAMFILES',
    'PROGRAMFILES(X86)',
    'USERDOMAIN',
    'USERNAME',
  ])
  for (const name of Object.keys(process.env))
    if (!allowed.has(name.toUpperCase())) delete process.env[name]
  const unavailable = 'http://127.0.0.1:1'
  Object.assign(process.env, {
    HOME: home,
    USERPROFILE: home,
    XDG_CONFIG_HOME: join(home, 'config'),
    XDG_CACHE_HOME: join(home, 'cache'),
    APPDATA: join(home, 'roaming'),
    LOCALAPPDATA: join(home, 'local'),
    CODEX_HOME: join(home, 'codex'),
    CLAUDE_CONFIG_DIR: join(home, 'claude'),
    CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
    DISABLE_TELEMETRY: '1',
    DISABLE_AUTOUPDATER: '1',
    ANTHROPIC_API_KEY: 'local-fixture',
    OPENAI_API_KEY: 'local-fixture',
    ANTHROPIC_BASE_URL: url,
    OPENAI_BASE_URL: url + '/v1',
    HTTP_PROXY: unavailable,
    HTTPS_PROXY: unavailable,
    ALL_PROXY: unavailable,
    NO_PROXY: '127.0.0.1,localhost',
  })
  for (const name of ['project', 'codex', 'claude', 'local', 'roaming']) await mkdir(join(home, name))
  await writeFile(
    join(home, 'codex', 'config.toml'),
    `model_provider = "fixture"
model = "gpt-5"
check_for_update_on_startup = false
[model_providers.fixture]
name = "Local scripted provider"
base_url = "${url}/v1"
env_key = "OPENAI_API_KEY"
wire_api = "responses"
supports_websockets = false
requires_openai_auth = false
[analytics]
enabled = false
`,
  )
}

const programs = installed()
const clients: Client[] = (['codex', 'claude'] as const).filter((name) => programs[name])

test(
  'installed CLIs resume an independent proposal and use real MCP for a handoff',
  {
    skip: !clients.length && 'No Codex or Claude Code on PATH',
    timeout: 90000,
  },
  async (t) => {
    t.diagnostic(
      'Using temporary CLI profiles and a scripted loopback responder for ' + clients.join(' + '),
    )
    const home = await realpath(await mkdtemp(join(tmpdir(), 'dugout-native-')))
    const project = join(home, 'project')
    const engine = new Engine(new Ledger())
    const [lead, reviewer] = clients
    const nonce = randomUUID()
    const ask = 'proposal-' + nonce,
      follow = 'implement-' + nonce,
      review = 'verify-' + nonce
    const first = (client: Client) => 'idea-' + client + '-' + nonce
    const posted = new Set<Client>(),
      searched = new Set<Client>(),
      resumed = new Set<Client>()
    const leaks = new Set<Client>()
    const mock = await serveModel((client, input, tools) => {
      if (!input.includes(ask)) return { text: 'Example' } // Optional title generation.
      if (clients.some((other) => other !== client && input.includes(first(other)))) leaks.add(client)
      if (!input.includes(client === lead ? follow : review)) return { text: first(client) }
      if (input.includes(first(client))) resumed.add(client)
      if (posted.has(client)) return { text: 'Finished ' + client }
      const name = client === 'codex' ? 'room_post' : 'mcp__dugout__room_post'
      if (client === 'claude' && !tools.includes(name) && !searched.has(client)) {
        searched.add(client)
        return { text: '', call: { name: 'ToolSearch', input: { query: 'select:' + name } } }
      }
      posted.add(client)
      const next = client === lead && reviewer
      return {
        text: '',
        call: {
          name,
          input: {
            body: next ? review : 'Checked ' + nonce,
            to: next ? ['#review'] : [],
            visibility: 'room',
            delivery: 'queue',
          },
        },
      }
    })
    try {
      await isolate(home, mock.url)
      engine.register(localHost('local', home, [{ path: project, git: false }], programs))
      const roomId = engine.execute(
        '',
        action.parse({
          type: 'create',
          name: 'Native handoff',
          seats: clients.map((provider) => ({
            provider,
            handle: provider,
            duties: provider === reviewer ? ['review'] : [],
            host: 'local',
            workspace: { mode: 'folder', path: project },
          })),
        }),
      )
      const room = engine.room(roomId)
      const run = async (body: string, to: string[], visibility: string) => {
        const before = room.turns.length
        engine.execute(roomId, action.parse({ type: 'post', body, to, visibility }))
        await until(() => room.turns.length > before && engine.running.size === 0, 35000)
        for (const turn of room.turns.slice(before))
          assert.equal(turn.status, 'done', turn.handle + ' turn failed')
      }
      await run(ask, ['@all'], reviewer ? 'independent' : 'direct')
      const original = room.seats.map((s) => s.session)
      assert.ok(original.every(Boolean))
      for (const name of clients)
        assert.ok(room.messages.some((m) => m.from === name && m.body === first(name)))
      await run(follow, ['@' + lead], 'room')
      assert.deepEqual(leaks, new Set(), 'Independent replies must stay private')
      assert.deepEqual(
        resumed,
        new Set(clients),
        'Each second request must include its own prior answer',
      )
      assert.deepEqual(
        room.seats.map((s) => s.session),
        original,
      )
      if (reviewer)
        assert.deepEqual(room.messages.find((m) => m.body === review)?.recipients, [reviewer])
      assert.equal(
        room.messages.filter((m) => m.body === 'Checked ' + nonce).length,
        1,
        'The last MCP post must arrive once',
      )
      assert.equal(room.turns.length, clients.length * 2)
      for (const name of clients)
        assert.ok(room.messages.some((m) => m.from === name && m.body === 'Finished ' + name))
    } finally {
      await engine.close()
      mock.close()
      await rm(home, { recursive: true, force: true, maxRetries: 6 })
    }
  },
)
