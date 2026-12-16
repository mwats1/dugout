import { createServer } from 'node:http'
import { once } from 'node:events'
import { randomBytes } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { z } from 'zod'
import { json, readJson, explain } from '../http.ts'
import type { Callbacks } from '../runner.ts'
import { roomTool } from '../schema.ts'

const approval = z.object({
  name: z.literal('dugout_permission'),
  input: z.object({
    tool_name: z.string(),
    input: z.unknown(),
  }),
})

/** A turn-local capability. A CLI never gets the control server's credentials. */
export async function openBridge(io: Callbacks, claude = false) {
  const secret = randomBytes(32).toString('base64url')
  let closed = false
  const server = createServer(async (req, res) => {
    if (
      closed ||
      io.signal.aborted ||
      req.method !== 'POST' ||
      req.url !== '/' ||
      req.headers.origin ||
      req.headers.authorization !== 'Bearer ' + secret
    )
      return json(res, { error: 'Turn unavailable.' }, 403)
    try {
      const raw = await readJson(req, 1024 * 1024)
      const request = claude && approval.safeParse(raw)
      if (request && request.success) {
        const { tool_name, input } = request.data.input
        const ok = await io.permission('Claude Code · ' + tool_name, JSON.stringify(input, null, 2))
        return json(
          res,
          ok
            ? { behavior: 'allow', updatedInput: input }
            : { behavior: 'deny', message: 'Declined by human.' },
        )
      }
      const tool = roomTool.parse(raw)
      io.activity(tool.name)
      json(res, await io.tool(tool))
    } catch (err) {
      json(res, { error: explain(err) }, 400)
    }
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const addr = server.address()
  if (!addr || typeof addr === 'string') throw new Error('No room channel.')
  const config = {
    command: process.execPath,
    args: [fileURLToPath(new URL('./room-mcp.ts', import.meta.url))],
    env: { DUGOUT_PORT: String(addr.port), DUGOUT_TOKEN: secret, DUGOUT_PERMISSION: claude ? '1' : '0' },
  }
  return {
    config,
    close: () => {
      closed = true
      server.close()
      server.closeAllConnections()
    },
  }
}

export type BridgeConfig = Awaited<ReturnType<typeof openBridge>>['config']
