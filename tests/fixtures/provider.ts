/** Offline CLI protocol double. Spawns Dugout's actual stdio MCP and uses its tools. */
import { createInterface } from 'node:readline'
import assert from 'node:assert/strict'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import type { BridgeConfig } from '../../src/host/bridge.ts'

const [kind, ...args] = process.argv.slice(2)
const id = 'test-' + kind
const flag = (key: string) => args[args.indexOf(key) + 1]
const emit = (frame: unknown) => process.stdout.write(JSON.stringify(frame) + '\n')
const ack = (seq: number, result: unknown) => emit({ jsonrpc: '2.0', id: seq, result })
const notice = (method: string, params: unknown) => emit({ jsonrpc: '2.0', method, params })
const ask = (method: string, params: unknown) => emit({ jsonrpc: '2.0', method, params, id: 'permit' })
assert.equal(process.env.DUGOUT_HOST_TOKEN, undefined)

async function tools(config: BridgeConfig) {
  const client = new Client({ name: 'dugout-test', version: '1' })
  const transport = new StdioClientTransport(config)
  await client.connect(transport)
  try {
    const list = await client.listTools()
    assert.equal(list.tools.length, kind === 'claude' ? 5 : 4)
    async function call(name: string, input: Record<string, unknown>) {
      const result = await client.callTool({ name, arguments: input })
      assert.ok(!result.isError, JSON.stringify(result.content))
      return JSON.parse((result.content as { text: string }[])[0].text)
    }
    assert.equal((await call('room_roster', {}))[0].handle, '@alpha')
    assert.equal((await call('room_history', { pinned: true })).messages.length, 1)
    assert.ok((await call('room_post', { body: 'Can you review?', to: ['#review'] })).id)
    assert.ok((await call('room_ask_human', { question: 'Proceed?' })).id)
    if (kind === 'claude') {
      const decision = await call('dugout_permission', { tool_name: 'Edit', input: { file: 'test.ts' } })
      assert.deepEqual(decision, { behavior: 'allow', updatedInput: { file: 'test.ts' } })
    }
  } finally {
    await client.close()
  }
}

if (kind === 'claude') {
  assert.equal(flag('--permission-mode'), 'manual')
  assert.equal(flag('--permission-prompt-tool'), 'mcp__dugout__dugout_permission')
  assert.ok(args.includes('--print') && args.includes('--strict-mcp-config'))
  let prompt = ''
  for await (const chunk of process.stdin) prompt += chunk
  assert.equal(args.includes('--resume'), prompt.includes('again'))
  if (args.includes('--resume')) assert.equal(flag('--resume'), id)
  emit({
    type: 'system',
    subtype: 'init',
    session_id: id,
    mcp_servers: [{ name: 'dugout', status: 'connected' }],
  })
  emit({
    type: 'stream_event',
    event: { delta: { type: 'thinking_delta', thinking: 'private reasoning' } },
  })
  emit({ type: 'stream_event', event: { delta: { type: 'text_delta', text: 'Public update' } } })
  emit({ type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Edit' }] } })
  await tools(JSON.parse(flag('--mcp-config')).mcpServers.dugout)
  emit({ type: 'result', subtype: 'success', session_id: id, result: 'Claude complete' })
} else {
  const stdin = createInterface({ input: process.stdin })
  let config: BridgeConfig
  let resumed = false
  for await (const line of stdin) {
    const f = JSON.parse(line)
    const p = f.params
    if (f.method === 'initialize') {
      ack(f.id, { agentCapabilities: { loadSession: true } })
    } else if (f.method === 'initialized') continue
    else if (kind === 'codex') {
      if (f.method === 'thread/start' || f.method === 'thread/resume') {
        resumed = f.method === 'thread/resume'
        if (resumed) assert.equal(p.threadId, id)
        assert.equal(p.sandbox, 'workspace-write')
        assert.equal(p.approvalsReviewer, 'user')
        assert.ok(p.config.mcp_servers.dugout.required)
        assert.equal(p.approvalPolicy, 'on-request')
        assert.deepEqual(Object.keys(p.config.mcp_servers), ['dugout'])
        assert.deepEqual(p.config.mcp_servers.dugout.tools, {
          room_post: { approval_mode: 'approve' },
          room_history: { approval_mode: 'approve' },
          room_roster: { approval_mode: 'approve' },
          room_ask_human: { approval_mode: 'approve' },
        })
        config = p.config.mcp_servers.dugout
        ack(f.id, { thread: { id } })
      } else if (f.method === 'turn/start') {
        assert.equal(resumed, p.input[0].text.includes('again'))
        assert.equal(p.threadId, id)
        ack(f.id, { turn: { id: 'turn' } })
        if (p.input[0].text === 'cancel') continue
        await tools(config!)
        notice('item/agentMessage/delta', { threadId: id, turnId: 'turn', delta: 'Public update' })
        notice('item/completed', {
          threadId: id,
          item: { type: 'reasoning', text: 'private reasoning' },
        })
        ask('item/commandExecution/requestApproval', { threadId: id, command: 'echo testing' })
      } else if (f.id === 'permit') {
        assert.equal(f.result.decision, 'accept')
        notice('item/completed', {
          threadId: id,
          item: { type: 'agentMessage', text: 'Codex complete' },
        })
        notice('turn/completed', { threadId: id, turn: { id: 'turn', status: 'completed' } })
      } else if (f.method === 'turn/interrupt') {
        assert.equal(p.turnId, 'turn')
        ack(f.id, {})
        break
      }
    } else if (kind === 'agy') {
      if (f.method === 'session/new' || f.method === 'session/load') {
        resumed = f.method === 'session/load'
        if (resumed) {
          assert.equal(p.sessionId, id)
          notice('session/update', {
            sessionId: id,
            update: {
              sessionUpdate: 'agent_message_chunk',
              content: { type: 'text', text: 'prior reply' },
            },
          })
        }
        config = p.mcpServers[0]
        config.env = Object.fromEntries(
          p.mcpServers[0].env.map((v: { name: string; value: string }) => [v.name, v.value]),
        ) as BridgeConfig['env']
        ack(f.id, resumed ? {} : { sessionId: id })
      } else if (f.method === 'session/set_model') {
        assert.equal(p.modelId, 'sample-model')
        ack(f.id, {})
      } else if (f.method === 'session/prompt') {
        assert.equal(resumed, p.prompt[0].text.includes('again'))
        assert.equal(p.sessionId, id)
        await tools(config!)
        notice('session/update', {
          sessionId: id,
          update: {
            sessionUpdate: 'agent_thought_chunk',
            content: { type: 'text', text: 'private reasoning' },
          },
        })
        notice('session/update', {
          sessionId: id,
          update: {
            sessionUpdate: 'agent_message_chunk',
            content: { type: 'text', text: 'Public update' },
          },
        })
        ask('session/request_permission', {
          sessionId: id,
          toolCall: { title: 'Test' },
          options: [
            { kind: 'allow_always', optionId: 'always' },
            { kind: 'allow_once', optionId: 'once' },
          ],
        })
      } else if (f.id === 'permit') {
        assert.equal(f.result.outcome.optionId, 'once')
        notice('session/update', {
          sessionId: id,
          update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: ' complete' } },
        })
        ack(4, { stopReason: 'end_turn' })
      }
    }
  }
}
