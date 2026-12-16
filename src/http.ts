import type { IncomingMessage, ServerResponse } from 'node:http'
import { ZodError } from 'zod'

export async function readJson(req: IncomingMessage, limit = 256 * 1024): Promise<unknown> {
  if (req.headers['content-type']?.split(';')[0] !== 'application/json')
    throw new Error('Expected JSON.')
  const chunks: Buffer[] = []
  let n = 0
  for await (const chunk of req) {
    n += chunk.length
    if (n > limit) throw new Error('Request too large.')
    chunks.push(chunk)
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'))
}
export function json(res: ServerResponse, value: unknown, status = 200) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  })
  res.end(JSON.stringify(value))
}
export function explain(error: unknown) {
  if (error instanceof ZodError)
    return error.issues
      .map((i) => i.path.join('.') + ' ' + i.message)
      .join(', ')
      .slice(0, 500)
  return (error instanceof Error ? error.message : 'Unexpected error.').slice(0, 1500)
}
