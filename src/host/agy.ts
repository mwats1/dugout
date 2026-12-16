import type { Job, Callbacks } from '../runner.ts'
import type { BridgeConfig } from './bridge.ts'
import { Channel, type Program } from './process.ts'

export async function agy(binary: Program, job: Job, cwd: string, bridge: BridgeConfig, io: Callbacks) {
  const cli = new Channel(binary, ['acp', '--stdio', '--sandbox'], cwd, io.signal)
  const mcpServers = [
    {
      name: 'dugout',
      ...bridge,
      env: Object.entries(bridge.env).map(([name, value]) => ({ name, value })),
    },
  ]
  let session = '',
    reply = '',
    prompted = false
  function prompt() {
    prompted = true
    cli.request(4, 'session/prompt', {
      sessionId: session,
      prompt: [{ type: 'text', text: job.prompt }],
    })
    cli.cancel = () =>
      cli.send({ jsonrpc: '2.0', method: 'session/cancel', params: { sessionId: session } })
  }
  try {
    cli.request(1, 'initialize', {
      protocolVersion: 1,
      clientCapabilities: {},
      clientInfo: { name: 'dugout', version: '0.1.0' },
    })
    for await (const f of cli.frames()) {
      if (!f.method) {
        if (f.id === 1) {
          const caps = f.result.agentCapabilities
          if (job.session && !caps?.loadSession && !caps?.sessionCapabilities?.resume)
            throw new Error('This version of agy cannot reload sessions. Upgrade Antigravity CLI.')
          const method = !job.session
            ? 'session/new'
            : caps.loadSession
              ? 'session/load'
              : 'session/resume'
          cli.request(2, method, { cwd, mcpServers, sessionId: job.session })
        } else if (f.id === 2) {
          session = f.result.sessionId || job.session
          io.ready(session, cwd)
          if (job.model) {
            const option = f.result.configOptions?.find(
              (o: { category: string }) => o.category === 'model',
            )
            if (option)
              cli.request(3, 'session/set_config_option', {
                sessionId: session,
                configId: option.id,
                value: job.model,
              })
            else cli.request(3, 'session/set_model', { sessionId: session, modelId: job.model })
          } else prompt()
        } else if (f.id === 3) prompt()
        else if (f.id === 4) {
          if (f.result.stopReason !== 'end_turn')
            throw new Error('Antigravity stopped: ' + f.result.stopReason)
          return reply
        }
        continue
      }
      const p = f.params
      if (f.method === 'session/request_permission' && 'id' in f) {
        const once = p.options.find((o: { kind: string }) => o.kind === 'allow_once')
        const ok =
          prompted &&
          session === p.sessionId &&
          once &&
          (await io.permission(p.toolCall.title || 'Allow tool?', JSON.stringify(p.toolCall, null, 2)))
        cli.respond(f, {
          outcome: ok ? { outcome: 'selected', optionId: once.optionId } : { outcome: 'cancelled' },
        })
      } else if ('id' in f) cli.reject(f)
      // session/load replays the old transcript. Don't publish it as this turn's reply.
      else if (prompted && f.method === 'session/update' && p.sessionId === session) {
        const u = p.update
        if (u.sessionUpdate === 'agent_message_chunk' && u.content.type === 'text') {
          reply += u.content.text
          io.preview(reply)
        } else if (u.sessionUpdate === 'tool_call') io.activity(u.title || u.kind || 'Using tool')
      }
    }
    throw new Error('No response from Antigravity.')
  } finally {
    await cli.close()
  }
}
