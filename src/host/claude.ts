import type { Job, Callbacks } from '../runner.ts'
import type { BridgeConfig } from './bridge.ts'
import { Channel, type Program } from './process.ts'

export function claudeArgs(bridge: BridgeConfig, independent = false) {
  return [
    '--print',
    '--verbose',
    '--output-format',
    'stream-json',
    '--include-partial-messages',
    '--permission-mode',
    independent ? 'plan' : 'manual',
    '--permission-prompt-tool',
    'mcp__dugout__dugout_permission',
    '--strict-mcp-config',
    '--mcp-config',
    JSON.stringify({ mcpServers: { dugout: bridge } }),
    '--allowedTools',
    'mcp__dugout__room_post,mcp__dugout__room_roster,mcp__dugout__room_history,mcp__dugout__room_ask_human',
  ]
}

export async function claude(
  binary: Program,
  job: Job,
  cwd: string,
  bridge: BridgeConfig,
  io: Callbacks,
) {
  const args = claudeArgs(bridge, job.independent)
  if (job.session) args.push('--resume', job.session)
  if (job.model) args.push('--model', job.model)
  const cli = new Channel(binary, args, cwd, io.signal)
  let session = '',
    preview = ''
  try {
    cli.prompt(job.prompt)
    for await (const f of cli.frames()) {
      if (!session && f.session_id && f.type === 'system' && f.subtype === 'init') {
        session = f.session_id
        io.ready(session, cwd)
        const room = f.mcp_servers?.find((s: { name: string }) => s.name === 'dugout')
        if (room?.status === 'failed')
          throw new Error('Claude Code could not connect to the room tools.')
      }
      if (f.type === 'stream_event' && f.event.type === 'message_start') preview = ''
      if (f.type === 'stream_event' && f.event.delta?.type === 'text_delta') {
        preview += f.event.delta.text
        io.preview(preview)
      }
      if (f.type === 'assistant') {
        for (const block of f.message?.content || []) {
          if (block.type === 'tool_use') io.activity(block.name)
        }
      }
      if (f.type === 'result') {
        if (f.is_error || f.subtype !== 'success')
          throw new Error(f.result || f.errors?.join('\n') || f.subtype)
        if (!session || f.session_id !== session)
          throw new Error('Claude did not confirm the expected session.')
        return String(f.result ?? '')
      }
    }
    throw new Error('No response from Claude Code.')
  } finally {
    await cli.close()
  }
}
