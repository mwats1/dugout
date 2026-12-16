/** No prompt is sent by these checks. Don't print account identifiers or raw responses. */
import { mkdtemp, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { setTimeout as wait } from 'node:timers/promises'
import { Channel, type Program } from './host/process.ts'
import { installed } from './host/local.ts'
import { openBridge, type BridgeConfig } from './host/bridge.ts'
import { claudeArgs } from './host/claude.ts'
import { codexOptions } from './host/codex.ts'
import { providerNames } from './shared.ts'

const tools = ['room_post', 'room_history', 'room_ask_human', 'room_roster']
const cwd = await mkdtemp(join(tmpdir(), 'dugout-check-'))
const clientInfo = { name: 'dugout', title: 'Dugout', version: '0.1.0' }

async function check(
  name: 'codex' | 'agy' | 'claude',
  binary: Program,
  bridge: BridgeConfig,
  signal: AbortSignal,
) {
  const args = {
    codex: ['app-server', '--stdio'],
    claude: [...claudeArgs(bridge), '--no-session-persistence', '--input-format', 'stream-json'],
    agy: ['acp', '--stdio', '--sandbox'],
  }
  const cli = new Channel(binary, args[name], cwd, signal)
  const control = (subtype: string) =>
    cli.send({ type: 'control_request', request_id: subtype, request: { subtype } })
  try {
    if (name === 'claude') control('initialize')
    else
      cli.request(
        1,
        'initialize',
        name === 'codex' ? { clientInfo } : { clientInfo, protocolVersion: 1, clientCapabilities: {} },
      )
    for await (const f of cli.frames()) {
      if (f.method) {
        if ('id' in f) cli.reject(f)
        continue
      }
      if (name === 'agy' && f.id === 1) {
        const capabilities = f.result?.agentCapabilities
        if (!capabilities?.loadSession && !capabilities?.sessionCapabilities?.resume) break
        return 'ACP ready, session reload advertised'
      }
      if (name === 'codex') {
        if (f.id === 1) {
          cli.send({ jsonrpc: '2.0', method: 'initialized' })
          cli.request(2, 'thread/start', { ...codexOptions(bridge, cwd, true), ephemeral: true })
        } else if (f.id === 2) {
          cli.request(3, 'mcpServerStatus/list', { threadId: f.result.thread.id, serverName: 'dugout' })
        } else if (f.id === 3) {
          const server = f.result.data.find((s: { name: string }) => s.name === 'dugout')
          if (!tools.every((tool) => server?.tools?.[tool])) break
          return 'Ephemeral session found all room tools'
        }
      }
      if (name === 'claude' && f.type === 'control_response') {
        if (f.response.subtype !== 'success') break
        if (f.response.request_id === 'initialize') control('mcp_status')
        else if (f.response.request_id === 'mcp_status') {
          const server = f.response.response?.mcpServers?.find(
            (s: { name: string }) => s.name === 'dugout',
          )
          if (server?.status === 'pending') {
            await wait(350, undefined, { signal })
            control('mcp_status')
          } else {
            const names = server?.tools?.map((tool: { name: string }) => tool.name)
            if (![...tools, 'dugout_permission'].every((n) => names?.includes(n))) break
            return 'Room tools and permission callback connected'
          }
        }
      }
    }
    throw new Error('Missing protocol capabilities')
  } finally {
    await cli.close()
  }
}

try {
  console.log('Checking installed CLIs. No model prompts will be sent.\n')
  const programs = installed()
  for (const name of ['codex', 'claude', 'agy'] as const) {
    const binary = programs[name]
    const label = providerNames[name].padEnd(16)
    if (!binary) {
      console.log(label, '– Not on PATH')
      continue
    }
    const signal = AbortSignal.timeout(30000)
    const bridge = await openBridge(
      {
        signal,
        activity() {},
        ready() {},
        preview() {},
        permission: async () => false,
        tool: async () => {
          throw new Error('No room attached.')
        },
      },
      name === 'claude',
    )
    try {
      console.log(label, '✓', await check(name, binary, bridge.config, signal))
    } catch {
      console.error(
        label,
        '×',
        signal.aborted ? 'Timed out.' : 'Handshake failed.',
        'Check the CLI version and sign in directly.',
      )
      process.exitCode = 1
    } finally {
      bridge.close()
    }
  }
  console.log('\nThese probes do not verify model access, subscription limits or billing.')
} finally {
  await rm(cwd, { force: true, recursive: true, maxRetries: 3 })
}
