import { randomBytes } from 'node:crypto'
import { once } from 'node:events'
import { readFile } from 'node:fs/promises'
import { createServer, type ServerResponse } from 'node:http'
import { extname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Engine } from './engine.ts'
import { Ledger } from './ledger.ts'
import { example, practice } from './practice.ts'
import { explain, json, readJson } from './http.ts'
import { action } from './schema.ts'
import { acceptHosts } from './host/link.ts'
import { projectAt } from './host/workspace.ts'
import type { Runner } from './runner.ts'
import { requireThat } from './inbox.ts'

const mime: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.svg': 'image/svg+xml',
}
const dist = fileURLToPath(new URL('../dist/', import.meta.url))

export async function serve(options: {
  home: string
  local: Runner
  port: number
  seed?: boolean
  origin?: string
}) {
  const ledger = new Ledger(join(options.home, 'rooms.sqlite'))
  if (!ledger.rooms.size && options.seed !== false) {
    const room = example()
    ledger.commit(room.id, { kind: 'create', room })
  }
  // A project added through the UI must be available after restart. Recheck the
  // exact canonical path, never silently follow a replacement link elsewhere.
  const roots = new Set(
    [...ledger.rooms.values()].flatMap((r) =>
      r.seats.filter((s) => s.host === 'local').map((s) => s.workspace.path),
    ),
  )
  for (const path of roots) {
    if (options.local.info.projects.some((p) => p.path === path)) continue
    try {
      const project = await projectAt(path)
      if (project.path === path) options.local.info.projects.push(project)
    } catch {
      /* The missing project remains visible on the seat for recovery. */
    }
  }
  const engine = new Engine(ledger)
  engine.register(options.local)
  engine.register(practice)
  const token = randomBytes(32).toString('base64url')
  const watchers = new Set<ServerResponse>()
  function publish(line: string) {
    for (const res of watchers) {
      if (res.writableLength > 512 * 1024) res.destroy()
      else res.write(line + '\n')
    }
  }
  // Saved changes invalidate the snapshot. Streaming text updates just the
  // transient preview; avoid re-fetching an entire transcript on every token.
  let flush: NodeJS.Timeout | undefined
  let dirty = false
  const live = new Set<string>()
  function schedule() {
    flush ??= setTimeout(() => {
      flush = undefined
      if (dirty) publish('change')
      else for (const id of live) publish(JSON.stringify({ id, live: engine.liveIn(engine.room(id)) }))
      dirty = false
      live.clear()
    }, 85)
  }
  engine.changed = () => {
    dirty = true
    schedule()
  }
  engine.liveChanged = (room) => {
    live.add(room.id)
    schedule()
  }
  const heartbeat = setInterval(() => publish('heartbeat'), 15000)
  const server = createServer(async (req, res) => {
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'",
    )
    res.setHeader('Referrer-Policy', 'no-referrer')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('X-Frame-Options', 'DENY')
    res.setHeader('Cache-Control', 'no-store')
    try {
      const host = req.headers.host || ''
      if (
        !/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host) &&
        (!options.origin || host !== new URL(options.origin).host)
      )
        return json(res, { error: 'Use the local server address.' }, 403)
      if (
        req.headers.origin &&
        req.headers.origin !== 'http://' + host &&
        req.headers.origin !== options.origin
      )
        return json(res, { error: 'Cross-origin requests are disabled.' }, 403)
      const url = new URL(req.url || '/', 'http://localhost')
      if (url.pathname.startsWith('/api/')) {
        if (req.headers.authorization !== 'Bearer ' + token)
          return json(res, { error: 'Open the current link from your terminal.' }, 401)
        const id = url.searchParams.get('room') || ''
        if (req.method === 'GET' && url.pathname === '/api/watch') {
          res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', 'X-Accel-Buffering': 'no' })
          watchers.add(res)
          res.write('change\n')
          res.once('close', () => watchers.delete(res))
          return
        }
        if (req.method === 'GET' && url.pathname === '/api/snapshot')
          return json(res, engine.snapshot(id))
        if (req.method === 'POST' && url.pathname === '/api/action') {
          const cmd = action.parse(await readJson(req))
          if (cmd.type === 'example') {
            const r = example()
            ledger.commit(r.id, { kind: 'create', room: r })
            return json(res, { id: r.id })
          }
          if (cmd.type === 'models') {
            const host = engine.hosts.get(cmd.host)
            requireThat(
              host?.models && host.info.providers.includes(cmd.provider),
              'Provider not available on this host.',
            )
            const models = await host.models(cmd.provider)
            return json(res, { id, models })
          }
          if (cmd.type === 'inspect') {
            const room = engine.room(id)
            const seat = room.seats.find((s) => s.host === cmd.host && s.cwd)
            const host = engine.hosts.get(cmd.host)
            requireThat(
              seat && host?.inspect,
              'This workspace is not available. Start a turn on a connected host first.',
            )
            const changes = await host.inspect(room.id, seat.workspace)
            requireThat(changes.cwd === seat.cwd, 'Workspace changed. Check the host before continuing.')
            return json(res, { id, changes })
          }
          if (cmd.type === 'project') {
            const project = await projectAt(cmd.path)
            const { projects } = options.local.info
            if (!projects.find((p) => p.path === project.path)) projects.push(project)
            engine.changed()
            return json(res, { id, project })
          }
          return json(res, { id: engine.execute(id, cmd) })
        }
        return json(res, { error: 'Unknown request.' }, 404)
      }
      const file = url.pathname === '/' ? '/index.html' : url.pathname
      if (
        req.method !== 'GET' ||
        !/^\/(index\.html|dugout\.svg|assets\/[\w.-]+)$/.test(file) ||
        !mime[extname(file)]
      )
        return json(res, { error: 'Not found.' }, 404)
      const bytes = await readFile(join(dist, file))
      res.writeHead(200, { 'Content-Type': mime[extname(file)] })
      res.end(bytes)
    } catch (err) {
      json(res, { error: explain(err) }, 400)
    }
  })
  const stopLinks = acceptHosts(server, engine, options.home)
  server.listen(options.port, '127.0.0.1')
  try {
    await once(server, 'listening')
  } catch (err) {
    clearInterval(heartbeat)
    stopLinks()
    await engine.close()
    throw err
  }
  const addr = server.address()
  requireThat(addr && typeof addr !== 'string', 'Cannot start server.')
  const url = 'http://127.0.0.1:' + addr.port
  return {
    engine,
    token,
    url,
    async close() {
      clearInterval(heartbeat)
      clearTimeout(flush)
      for (const watch of watchers) watch.end()
      server.close()
      server.closeAllConnections()
      stopLinks()
      await engine.close()
    },
  }
}
