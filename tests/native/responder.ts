/** A deterministic loopback model for testing the installed CLIs. No inference or project tools. */
import { randomUUID } from 'node:crypto'
import { createServer, type ServerResponse } from 'node:http'
import { once } from 'node:events'

type Request = {
  model: string
  input?: unknown[]
  messages?: unknown[]
  tools?: { name?: string; type?: string }[]
  stream?: boolean
}
type Call = { name: string; input: Record<string, unknown> }
export type Decision = { text: string; call?: Call }
export type Client = 'codex' | 'claude'
type Respond = (client: Client, input: string, tools: string[]) => Decision
const uid = () => randomUUID().replaceAll('-', '')

function json(res: ServerResponse, data: unknown) {
  res.writeHead(200, { 'Content-Type': 'application/json' })
  res.end(JSON.stringify(data))
}
function stream(res: ServerResponse) {
  res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' })
  let index = 0
  return (type: string, payload: Record<string, unknown>) => {
    const sequence_number = type.startsWith('response.') ? index++ : undefined
    res.write(`event: ${type}\ndata: ${JSON.stringify({ type, sequence_number, ...payload })}\n\n`)
  }
}

/** Responses streaming events consumed by Codex App Server. */
function codex(res: ServerResponse, body: Request, { text, call }: Decision) {
  const part = { type: 'output_text', text, annotations: [] }
  const common = { id: (call ? 'fc_' : 'msg_') + uid(), status: 'completed' }
  const item = call
    ? {
        ...common,
        type: 'function_call',
        call_id: 'call_' + uid(),
        namespace: 'mcp__dugout',
        name: call.name,
        arguments: JSON.stringify(call.input),
      }
    : { ...common, type: 'message', role: 'assistant', phase: 'final_answer', content: [part] }
  const response = {
    id: 'resp_' + uid(),
    object: 'response',
    created_at: Math.floor(Date.now() / 1000),
    model: body.model,
    status: 'completed',
    output: [item],
    usage: {
      input_tokens: 90,
      output_tokens: 10,
      total_tokens: 100,
      input_tokens_details: { cached_tokens: 0 },
      output_tokens_details: { reasoning_tokens: 0 },
    },
  }
  if (body.stream === false) return json(res, response)
  const emit = stream(res)
  const address = { output_index: 0, item_id: item.id }
  emit('response.created', { response: { ...response, status: 'in_progress', output: [] } })
  emit('response.output_item.added', {
    output_index: 0,
    item: { ...item, status: 'in_progress', ...(call ? { arguments: '' } : { content: [] }) },
  })
  if ('arguments' in item) {
    emit('response.function_call_arguments.delta', { ...address, delta: item.arguments })
    emit('response.function_call_arguments.done', { ...address, arguments: item.arguments })
  } else {
    const content = { ...address, content_index: 0 }
    emit('response.content_part.added', { ...content, part: { ...part, text: '' } })
    emit('response.output_text.delta', { ...content, delta: text })
    emit('response.output_text.done', { ...content, text })
    emit('response.content_part.done', { ...content, part })
  }
  emit('response.output_item.done', { output_index: 0, item })
  emit('response.completed', { response })
  res.end()
}

/** Claude Code consumes Messages events and can defer tool schemas until ToolSearch. */
function claude(res: ServerResponse, body: Request, { text, call }: Decision) {
  const block = call
    ? { type: 'tool_use', id: 'toolu_' + uid(), name: call.name, input: call.input }
    : { type: 'text', text }
  const message = {
    id: 'msg_' + uid(),
    type: 'message',
    role: 'assistant',
    model: body.model,
    content: [block],
    stop_reason: call ? 'tool_use' : 'end_turn',
    stop_sequence: null,
    usage: {
      input_tokens: 100,
      output_tokens: 8,
      cache_creation_input_tokens: 0,
      cache_read_input_tokens: 0,
    },
  }
  if (!body.stream) return json(res, message)
  const emit = stream(res)
  emit('message_start', { message: { ...message, content: [], stop_reason: null } })
  emit('content_block_start', {
    index: 0,
    content_block: call ? { ...block, input: {} } : { ...block, text: '' },
  })
  emit('content_block_delta', {
    index: 0,
    delta: call
      ? { type: 'input_json_delta', partial_json: JSON.stringify(call.input) }
      : { type: 'text_delta', text },
  })
  emit('content_block_stop', { index: 0 })
  emit('message_delta', {
    delta: { stop_reason: message.stop_reason, stop_sequence: null },
    usage: { output_tokens: 8 },
  })
  emit('message_stop', {})
  res.end()
}

export async function serveModel(respond: Respond) {
  const server = createServer(async (req, res) => {
    try {
      let raw = ''
      for await (const chunk of req) raw += chunk
      const path = new URL(req.url!, 'http://localhost').pathname
      if (path.endsWith('/count_tokens')) return json(res, { input_tokens: 100 })
      if (path.endsWith('/models')) return json(res, { models: [], data: [] })
      const client = path.endsWith('/responses') ? 'codex' : path.endsWith('/messages') ? 'claude' : null
      if (!client) {
        res.writeHead(404)
        res.end()
        return
      }
      const body: Request = JSON.parse(raw)
      const tools = body.tools?.map((t) => t.name || t.type || '') || []
      const reply = respond(client, JSON.stringify(body.input ?? body.messages ?? []), tools)
      if (client === 'codex') codex(res, body, reply)
      else claude(res, body, reply)
    } catch {
      if (!res.headersSent) res.writeHead(400)
      res.end()
    }
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  if (!address || typeof address === 'string') throw new Error('Could not open loopback port')
  return {
    url: 'http://127.0.0.1:' + address.port,
    close() {
      server.close()
      server.closeAllConnections()
    },
  }
}
