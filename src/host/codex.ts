import type { Job, Callbacks } from '../runner.ts'
import type { BridgeConfig } from './bridge.ts'
import { Channel, type Program } from './process.ts'

export const codexOptions = (bridge: BridgeConfig, cwd: string, readOnly: boolean) => ({
  cwd,
  approvalPolicy: 'on-request',
  approvalsReviewer: 'user',
  sandbox: readOnly ? 'read-only' : 'workspace-write',
  // Codex can otherwise elicit a second approval for every room post. Only
  // this turn's private messaging server gets these four tool-level settings.
  config: {
    mcp_servers: {
      dugout: {
        ...bridge,
        required: true,
        enabled: true,
        tools: {
          room_roster: { approval_mode: 'approve' },
          room_history: { approval_mode: 'approve' },
          room_ask_human: { approval_mode: 'approve' },
          room_post: { approval_mode: 'approve' },
        },
      },
    },
  },
})

export async function codex(
  binary: Program,
  job: Job,
  cwd: string,
  bridge: BridgeConfig,
  io: Callbacks,
) {
  const cli = new Channel(binary, ['app-server', '--stdio'], cwd, io.signal)
  let thread = '',
    turn = '',
    final = '',
    preview = '',
    deltaId = ''
  const changes = new Map<string, string>()
  try {
    cli.request(1, 'initialize', { clientInfo: { name: 'dugout', title: 'Dugout', version: '0.1.0' } })
    for await (const f of cli.frames()) {
      const p = f.params ?? {}
      if (!f.method) {
        if (f.id === 1) {
          cli.send({ jsonrpc: '2.0', method: 'initialized' })
          cli.request(2, job.session ? 'thread/resume' : 'thread/start', {
            ...codexOptions(bridge, cwd, job.independent),
            ...(job.session && { threadId: job.session, excludeTurns: true }),
            model: job.model || undefined,
          })
        } else if (f.id === 2) {
          thread = f.result.thread.id
          io.ready(thread, cwd)
          cli.request(3, 'turn/start', {
            threadId: thread,
            input: [{ type: 'text', text: job.prompt, text_elements: [] }],
          })
        } else if (f.id === 3) {
          turn = f.result.turn.id
          cli.cancel = () => cli.request(4, 'turn/interrupt', { threadId: thread, turnId: turn })
        }
        continue
      }
      if ('id' in f) {
        if (p.threadId && p.threadId !== thread) {
          cli.reject(f)
          continue
        }
        if (
          f.method === 'item/commandExecution/requestApproval' ||
          f.method === 'item/fileChange/requestApproval'
        ) {
          const file = f.method.includes('fileChange')
          const details = [p.reason, p.command, p.cwd, p.grantRoot, changes.get(p.itemId)]
            .filter(Boolean)
            .join('\n')
          const ok =
            !!details && (await io.permission(file ? 'Allow file changes?' : 'Allow command?', details))
          cli.respond(f, { decision: ok ? 'accept' : 'decline' })
        } else if (f.method === 'item/permissions/requestApproval') {
          cli.respond(f, { permissions: {}, scope: 'turn' })
        } else if (f.method === 'mcpServer/elicitation/request') {
          cli.respond(f, { action: 'decline', content: null, _meta: null })
        } else cli.reject(f)
        continue
      }
      if (!thread || p.threadId !== thread || (turn && p.turnId && p.turnId !== turn)) continue
      if (f.method === 'item/started') {
        const item = p.item
        if (item.type === 'commandExecution') io.activity('Running command')
        if (item.type === 'mcpToolCall') io.activity(item.tool)
        if (item.type === 'fileChange') {
          changes.set(item.id, JSON.stringify(item.changes, null, 2))
          io.activity('Editing files')
        }
      }
      if (f.method === 'item/agentMessage/delta') {
        if (p.itemId !== deltaId) {
          preview = ''
          deltaId = p.itemId
        }
        preview += p.delta
        io.preview(preview)
      }
      if (
        f.method === 'item/completed' &&
        p.item.type === 'agentMessage' &&
        p.item.phase !== 'commentary'
      )
        final = p.item.text
      if (f.method === 'turn/completed' && (!turn || p.turn.id === turn)) {
        if (p.turn.status !== 'completed')
          throw new Error(p.turn.error?.message || 'Codex ' + p.turn.status)
        return final
      }
    }
    throw new Error('No response from Codex.')
  } finally {
    await cli.close()
  }
}
