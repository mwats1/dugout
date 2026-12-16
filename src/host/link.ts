import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import type { Server } from 'node:http'
import { join } from 'node:path'
import { WebSocket, WebSocketServer } from 'ws'
import { z } from 'zod'
import type { Changes, ModelChoice } from '../shared.ts'
import { handle, hostInfo, liveProvider, modelChoice, roomTool, workspaceSchema } from '../schema.ts'
import { explain } from '../http.ts'
import type { Engine } from '../engine.ts'
import type { Callbacks, Runner, Job } from '../runner.ts'

const nameSchema = handle.refine((s) => s !== 'local' && s !== 'practice', 'Pick a distinct host name.')
const digest = (value: string) => createHash('sha256').update(value).digest()
export function pair(home: string, host: string) {
  const name = nameSchema.parse(host)
  const key = randomBytes(32).toString('base64url')
  mkdirSync(join(home, 'links'), { recursive: true, mode: 0o700 })
  writeFileSync(join(home, 'links', name), digest(key), { mode: 0o600 })
  return key
}
function authorized(home: string, host: string, header: string | undefined) {
  try {
    const hash = readFileSync(join(home, 'links', nameSchema.parse(host)))
    return !!header?.startsWith('Bearer ') && timingSafeEqual(hash, digest(header.slice(7)))
  } catch {
    return false
  }
}

const event = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('hello'), info: hostInfo }),
  z.object({
    kind: z.literal('models'),
    id: z.string(),
    models: z.array(modelChoice).max(200).optional(),
    error: z.string().optional(),
  }),
  z.object({
    kind: z.literal('changes'),
    id: z.string(),
    error: z.string().optional(),
    changes: z
      .object({
        cwd: z.string(),
        branch: z.string().optional(),
        head: z.string().optional(),
        status: z.array(z.string()),
        diff: z.string(),
        truncated: z.boolean(),
      })
      .optional(),
  }),
  z.object({
    kind: z.literal('ready'),
    id: z.string(),
    session: z.string().min(1).max(300),
    cwd: z.string().max(4096),
  }),
  z.object({ kind: z.literal('preview'), id: z.string(), text: z.string() }),
  z.object({ kind: z.literal('activity'), id: z.string(), text: z.string() }),
  z.object({
    kind: z.literal('permission'),
    id: z.string(),
    call: z.string(),
    title: z.string(),
    detail: z.string(),
  }),
  z.object({ kind: z.literal('tool'), id: z.string(), call: z.string(), tool: roomTool }),
  z.object({ kind: z.literal('done'), id: z.string(), text: z.string() }),
  z.object({ kind: z.literal('error'), id: z.string(), text: z.string() }),
])
type Task = { io: Callbacks; resolve: (text: string) => void; reject: (e: Error) => void }
const send = (socket: WebSocket, data: unknown) => {
  if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(data))
}

/** Bound human-initiated queries independently of any running turn. */
function queries<T>(ws: WebSocket) {
  const pending = new Map<string, (value?: T, error?: string) => void>()
  return {
    send: (request: object) =>
      new Promise<T>((resolve, reject) => {
        if (ws.readyState !== WebSocket.OPEN) return reject(new Error('Host is disconnecting.'))
        const id = randomUUID()
        const timeout = setTimeout(() => pending.get(id)?.(undefined, 'Host request timed out.'), 20000)
        pending.set(id, (value, error) => {
          pending.delete(id)
          clearTimeout(timeout)
          if (value !== undefined) resolve(value)
          else reject(new Error(error || 'Host request failed.'))
        })
        send(ws, { ...request, id })
      }),
    finish: (id: string, value?: T, error?: string) => pending.get(id)?.(value, error),
    close() {
      for (const finish of pending.values()) finish(undefined, 'Host disconnected.')
    },
  }
}

/** The host opens an outbound link. A host key only authorizes that named worker. */
export function acceptHosts(server: Server, engine: Engine, home: string) {
  const links = new WebSocketServer({ noServer: true, maxPayload: 2 ** 21 })
  server.on('upgrade', (req, socket, head) => {
    const name = req.url?.match(/^\/host\/([a-z0-9-]+)$/)?.[1]
    if (!name || req.headers.origin || !authorized(home, name, req.headers.authorization)) {
      socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n')
      return
    }
    links.handleUpgrade(req, socket, head, (ws) => {
      const jobs = new Map<string, Task>()
      const inspections = queries<Changes>(ws)
      const catalogs = queries<ModelChoice[]>(ws)
      let unregister: (() => void) | undefined
      let alive = true
      const ping = setInterval(() => {
        if (!alive) return ws.terminate()
        alive = false
        ws.ping()
      }, 15000)
      ws.on('pong', () => {
        alive = true
      })
      ws.on('error', () => ws.terminate())
      ws.on('close', () => {
        clearInterval(ping)
        unregister?.()
        for (const job of jobs.values())
          job.reject(new Error('Host disconnected. Check it before retrying.'))
        jobs.clear()
        inspections.close()
        catalogs.close()
      })
      ws.on('message', async (data) => {
        try {
          const e = event.parse(JSON.parse(data.toString()))
          if (e.kind === 'hello') {
            if (unregister || e.info.name !== name || e.info.providers.includes('demo'))
              throw new Error('Bad host registration.')
            unregister = engine.register({
              info: e.info,
              run: (job, io) =>
                new Promise((resolve, reject) => {
                  if (ws.readyState !== WebSocket.OPEN)
                    return reject(new Error('Host is disconnecting.'))
                  const id = randomUUID()
                  jobs.set(id, { io, resolve, reject })
                  io.signal.addEventListener(
                    'abort',
                    () => {
                      send(ws, { kind: 'cancel', id })
                      setTimeout(() => jobs.delete(id), engine.cancellationMs + 1000).unref()
                    },
                    { once: true },
                  )
                  send(ws, { kind: 'run', id, job })
                }),
              inspect: (room, workspace) => inspections.send({ kind: 'inspect', room, workspace }),
              models: (provider) => catalogs.send({ kind: 'models', provider }),
              close: () => ws.terminate(),
            })
            send(ws, { kind: 'registered' })
            return
          }
          if (e.kind === 'models') {
            catalogs.finish(e.id, e.models, e.error)
            return
          }
          if (e.kind === 'changes') {
            inspections.finish(e.id, e.changes, e.error)
            return
          }
          const task = jobs.get(e.id)
          if (!task) return
          const { io } = task
          if (e.kind === 'done' || e.kind === 'error') {
            jobs.delete(e.id)
            if (e.kind === 'done') task.resolve(e.text)
            else task.reject(new Error(e.text))
          } else if (io.signal.aborted) return
          else if (e.kind === 'ready') io.ready(e.session, e.cwd)
          else if (e.kind === 'activity') io.activity(e.text)
          else if (e.kind === 'preview') io.preview(e.text)
          else {
            try {
              const value =
                e.kind === 'permission' ? await io.permission(e.title, e.detail) : await io.tool(e.tool)
              send(ws, { kind: 'response', call: e.call, value })
            } catch (err) {
              send(ws, { kind: 'response', call: e.call, error: explain(err) })
            }
          }
        } catch {
          ws.close(1008, 'Invalid host event or duplicate name')
        }
      })
    })
  })
  return () => {
    for (const ws of links.clients) ws.terminate()
    links.close()
  }
}

const jobSchema = z.object({
  room: z.string().uuid(),
  handle,
  workspace: workspaceSchema,
  provider: liveProvider,
  model: z.string().max(120),
  session: z.string().min(1).max(300).optional(),
  prompt: z.string(),
  independent: z.boolean(),
})
type Response = { resolve: (v: unknown) => void; reject: (e: Error) => void; id: string }

export function connectHost(origin: string, key: string, runner: Runner, onReady: () => void) {
  const url = new URL('/host/' + nameSchema.parse(runner.info.name), origin)
  if (
    url.protocol !== 'wss:' &&
    !(url.protocol === 'ws:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname))
  )
    throw new Error('Use wss:// or an SSH tunnel to loopback.')
  const ws = new WebSocket(url, {
    headers: { Authorization: 'Bearer ' + key },
    maxPayload: 2 ** 21,
    handshakeTimeout: 10000,
  })
  const controllers = new Map<string, AbortController>()
  const replies = new Map<string, Response>()
  const request = (id: string, data: object) =>
    new Promise<unknown>((resolve, reject) => {
      if (controllers.get(id)?.signal.aborted || ws.readyState !== WebSocket.OPEN)
        return reject(new Error('Turn stopped.'))
      const call = randomUUID()
      replies.set(call, { id, resolve, reject })
      send(ws, { ...data, id, call })
    })
  function abort(id: string) {
    controllers.get(id)?.abort()
    for (const [call, r] of replies)
      if (r.id === id) {
        r.reject(new Error('Turn stopped.'))
        replies.delete(call)
      }
  }
  let lastPing = Date.now()
  const timer = setInterval(() => {
    if (Date.now() - lastPing > 45000) ws.terminate()
  }, 10000)
  ws.on('ping', () => {
    lastPing = Date.now()
  })
  ws.on('open', () => send(ws, { kind: 'hello', info: runner.info }))
  ws.on('close', () => {
    clearInterval(timer)
    for (const id of controllers.keys()) abort(id)
  })
  ws.on('message', async (data) => {
    try {
      const e = JSON.parse(data.toString())
      if (e.kind === 'registered') return onReady()
      if (e.kind === 'cancel') return abort(e.id)
      if (e.kind === 'response') {
        const r = replies.get(e.call)
        replies.delete(e.call)
        if (e.error) r?.reject(new Error(e.error))
        else r?.resolve(e.value)
        return
      }
      const id = z.string().uuid().parse(e.id)
      if (e.kind === 'models') {
        const provider = liveProvider.parse(e.provider)
        try {
          if (!runner.models || !runner.info.providers.includes(provider)) throw new Error('Unavailable')
          const models = await runner.models(provider)
          send(ws, { kind: 'models', id, models })
        } catch {
          send(ws, { kind: 'models', id, error: 'The host could not list these models.' })
        }
        return
      }
      if (e.kind === 'inspect') {
        try {
          if (!runner.inspect) throw new Error('This host cannot inspect changes.')
          const changes = await runner.inspect(
            z.string().uuid().parse(e.room),
            workspaceSchema.parse(e.workspace),
          )
          send(ws, { kind: 'changes', id, changes })
        } catch (err) {
          send(ws, { kind: 'changes', id, error: explain(err) })
        }
        return
      }
      if (e.kind !== 'run' || controllers.has(id)) throw new Error('Invalid turn')
      const controller = new AbortController()
      controllers.set(id, controller)
      let preview = ''
      let flush: NodeJS.Timeout | undefined
      try {
        const job: Job = jobSchema.parse(e.job)
        const text = await runner.run(job, {
          signal: controller.signal,
          ready: (session, cwd) => send(ws, { kind: 'ready', id, session, cwd }),
          activity: (text) => send(ws, { kind: 'activity', id, text }),
          preview: (text) => {
            preview = text.slice(-2400)
            flush ??= setTimeout(() => {
              flush = undefined
              send(ws, { kind: 'preview', id, text: preview })
            }, 80)
          },
          permission: async (title, detail) =>
            (await request(id, { kind: 'permission', title, detail })) === true,
          tool: (tool) => request(id, { kind: 'tool', tool }),
        })
        send(ws, { kind: 'done', id, text })
      } catch (err) {
        send(ws, { kind: 'error', id, text: explain(err) })
      } finally {
        clearTimeout(flush)
        controllers.delete(id)
      }
    } catch {
      ws.close(1008, 'Invalid turn request')
    }
  })
  return ws
}
