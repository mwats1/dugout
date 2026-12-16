import { execFile } from 'node:child_process'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { modelChoice } from '../schema.ts'
import type { ModelChoice, Provider } from '../shared.ts'
import { Channel, providerEnv, type Program } from './process.ts'

type CLI = Exclude<Provider, 'demo'>

/** Query the installed CLI only on a human request. Return labels and IDs,
 * never raw startup frames, environment details or provider error messages. */
async function list(provider: CLI, program: Program, cwd: string) {
  const choices = new Map<string, ModelChoice>()
  function add(id: unknown, label: unknown) {
    const result = modelChoice.safeParse({ id, label: label || id })
    if (result.success && choices.size < 200 && !choices.has(result.data.id))
      choices.set(result.data.id, result.data)
  }
  if (provider === 'agy') {
    const { stdout } = await promisify(execFile)(program.file, [...program.args, 'models'], {
      windowsHide: true,
      cwd,
      env: providerEnv(),
      timeout: 15000,
      maxBuffer: 256 * 1024,
    })
    for (const line of stdout.split(/\r?\n/)) {
      const [id, label] = line.split('\t')
      if (label) add(id, label)
    }
  } else {
    const args =
      provider === 'codex'
        ? ['app-server', '--stdio']
        : [
            '--print',
            '--no-session-persistence',
            '--strict-mcp-config',
            '--input-format',
            'stream-json',
            '--output-format',
            'stream-json',
            '--verbose',
          ]
    const cli = new Channel(program, args, cwd, AbortSignal.timeout(15000))
    try {
      if (provider === 'codex')
        cli.request(1, 'initialize', { clientInfo: { name: 'dugout', version: '0.1.0' } })
      else
        cli.send({ type: 'control_request', request_id: 'models', request: { subtype: 'initialize' } })
      for await (const f of cli.frames()) {
        if (f.method) {
          if ('id' in f) cli.reject(f)
          continue
        }
        if (provider === 'claude') {
          if (f.type !== 'control_response' || f.response?.request_id !== 'models') continue
          for (const m of f.response.response?.models || []) {
            if (m.value !== 'default') add(m.resolvedModel || m.value, m.displayName || m.label)
          }
          break
        }
        if (f.id === 1) {
          cli.send({ jsonrpc: '2.0', method: 'initialized' })
          cli.request(2, 'model/list', { limit: 200, includeHidden: false })
        } else if (f.id === 2) {
          for (const m of f.result.data) if (!m.hidden) add(m.model || m.id, m.displayName)
          break
        }
      }
    } finally {
      await cli.close()
    }
  }
  return [...choices.values()]
}

export function modelCatalog(programs: Partial<Record<CLI, Program>>) {
  const cache = new Map<CLI, { expires: number; result: Promise<ModelChoice[]> }>()
  async function query(provider: CLI, program: Program) {
    const cwd = await mkdtemp(join(tmpdir(), 'dugout-models-'))
    try {
      return await list(provider, program, cwd)
    } catch {
      return []
    } finally {
      await rm(cwd, { recursive: true, force: true, maxRetries: 3 })
    }
  }
  return async (provider: CLI): Promise<ModelChoice[]> => {
    const program = programs[provider]
    if (!program) return []
    const cached = cache.get(provider)
    if (cached && cached.expires > Date.now()) return cached.result
    const result = query(provider, program)
    cache.set(provider, { expires: Date.now() + 300_000, result })
    const models = await result
    if (!models.length) cache.delete(provider)
    return models
  }
}
