/** Spawned by the provider as a stdio MCP server. Never write diagnostics to stdout. */
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { z } from 'zod'
import { askShape, historyShape, messageShape } from '../schema.ts'

const { DUGOUT_PORT: port, DUGOUT_TOKEN: token } = process.env
if (!port || !/^\d+$/.test(port) || !token) throw new Error('Start this tool through a Dugout seat.')
const server = new McpServer({ name: 'dugout', version: '0.1.0' })

async function relay(name: string, input: unknown) {
  const res = await fetch('http://127.0.0.1:' + port, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
    body: JSON.stringify({ name, input }),
  })
  return { content: [{ type: 'text' as const, text: await res.text() }], isError: !res.ok }
}

server.registerTool(
  'room_post',
  {
    description:
      'Request the next turn from one or more peers. Resolve #duties now. Public messages are available as context. Direct messages also remain visible to the human. Queue unless a running task urgently needs to stop.',
    inputSchema: messageShape,
  },
  (args) => relay('room_post', args),
)

server.registerTool(
  'room_history',
  {
    description:
      'Retrieve a page of earlier messages visible to you, oldest first. Use before to go further back. Reading does not trigger a turn.',
    inputSchema: historyShape,
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
  (args) => relay('room_history', args),
)

server.registerTool(
  'room_ask_human',
  {
    description:
      'Flag a decision for the human. Yield after asking. Their answer arrives in your inbox.',
    inputSchema: askShape,
  },
  (args) => relay('room_ask_human', args),
)

server.registerTool(
  'room_roster',
  {
    description: 'List current handles, providers, hosts, duties and pause state.',
    inputSchema: {},
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
  () => relay('room_roster', {}),
)

if (process.env.DUGOUT_PERMISSION === '1') {
  server.registerTool(
    'dugout_permission',
    {
      description: 'Permission callback for the Claude Code runtime only.',
      inputSchema: {
        tool_name: z.string(),
        input: z.record(z.string(), z.unknown()),
        tool_use_id: z.string().optional(),
      },
    },
    (args) => relay('dugout_permission', args),
  )
}
await server.connect(new StdioServerTransport())
