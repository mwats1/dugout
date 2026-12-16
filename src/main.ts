import { parseArgs } from 'node:util'
import { mkdir } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { setTimeout as wait } from 'node:timers/promises'
import { serve } from './server.ts'
import { projectAt } from './host/workspace.ts'
import { localHost } from './host/local.ts'
import { connectHost, pair } from './host/link.ts'
import { explain } from './http.ts'

async function main() {
  const { positionals: paths, values } = parseArgs({
    allowPositionals: true,
    options: {
      port: { type: 'string', default: '4417' },
      connect: { type: 'string', default: 'ws://127.0.0.1:4417' },
      empty: { type: 'boolean' },
      help: { type: 'boolean', short: 'h' },
    },
  })
  if (values.help) {
    console.log(`Usage
  npm start -- [folder ...] [--port 4417] [--empty]
  npm start -- pair NAME
  npm start -- host NAME FOLDER [FOLDER ...] [--connect ws://127.0.0.1:4417]

--empty skips the example on first run. Set DUGOUT_HOME to change the data directory.
For a linked host set DUGOUT_HOST_TOKEN on the worker, then connect over a private tunnel.`)
    return
  }
  const home = resolve(process.env.DUGOUT_HOME || join(homedir(), '.dugout'))
  await mkdir(home, { recursive: true, mode: 0o700 })
  if (paths[0] === 'pair') {
    if (paths.length !== 2) throw new Error('Provide a unique host name.')
    console.log(
      'Keep this host key private. Set DUGOUT_HOST_TOKEN on the worker to\n' + pair(home, paths[1]),
    )
    return
  }
  if (paths[0] === 'host') {
    const key = process.env.DUGOUT_HOST_TOKEN
    if (!key || paths.length < 3)
      throw new Error('Set DUGOUT_HOST_TOKEN and supply a host name and at least one project path.')
    const worker = localHost(paths[1], home, await Promise.all(paths.slice(2).map(projectAt)))
    for (;;) {
      const ws = connectHost(values.connect, key, worker, () => console.log(`${paths[1]} connected.`))
      ws.on('error', (err) => console.error(explain(err)))
      const code = await new Promise<number>((done) => ws.once('close', done))
      if (code === 1008)
        throw new Error('Host name rejected. Check for another connection with this name.')
      console.log('Link closed. Reconnecting in five seconds.')
      await wait(5000)
    }
  }
  const port = Number(values.port)
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error('Choose a valid port.')
  const raw = process.env.DUGOUT_ORIGIN
  const origin = raw ? new URL(raw).origin : undefined
  if (origin && !origin.startsWith('https://')) throw new Error('DUGOUT_ORIGIN must use HTTPS.')
  const { build } = await import('vite')
  await build({
    configFile: fileURLToPath(new URL('../vite.config.ts', import.meta.url)),
    logLevel: 'error',
  })
  const projects = await Promise.all((paths.length ? paths : [process.cwd()]).map(projectAt))
  const local = localHost('local', home, projects)
  const app = await serve({ port, home, local, seed: !values.empty, origin })
  console.log(
    `\n  Dugout   ·   ${local.info.providers.join(' · ') || 'Practice only'}\n\n  ${origin || app.url}/#${app.token}\n\n  Keep this control link private. Ctrl+C stops the server.\n`,
  )
  let closing = false
  async function stop() {
    if (closing) return
    closing = true
    await app.close()
  }
  process.on('SIGINT', stop)
  process.on('SIGTERM', stop)
}
main().catch((error) => {
  console.error(explain(error))
  process.exitCode = 1
})
