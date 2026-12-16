import { spawn } from 'node:child_process'
import { accessSync, constants } from 'node:fs'
import { isAbsolute, join, delimiter } from 'node:path'
import { createInterface } from 'node:readline'
import { setTimeout as delay } from 'node:timers/promises'

export type Program = { file: string; args: string[] }
export function locate(name: 'codex' | 'claude' | 'agy'): Program | undefined {
  const win = process.platform === 'win32'
  for (const dir of (process.env.PATH || '').split(delimiter)) {
    if (!isAbsolute(dir)) continue
    const binary = join(dir, name + (win ? '.exe' : ''))
    try {
      accessSync(binary, constants.X_OK)
      return { file: binary, args: [] }
    } catch {
      /* next */
    }
    // Windows npm shims require cmd.exe. Invoke their JS entry points directly instead.
    if (win && name !== 'agy') {
      const script = join(
        dir,
        'node_modules',
        name === 'codex' ? '@openai/codex/bin/codex.js' : '@anthropic-ai/claude-code/cli.js',
      )
      try {
        accessSync(script, constants.R_OK)
        return { file: process.execPath, args: [script] }
      } catch {
        /* next */
      }
    }
  }
}

// Provider events vary by CLI version. Only adapters interpret this wire representation.
export type Frame = Record<string, any>

export function providerEnv() {
  const env = { ...process.env }
  for (const key of Object.keys(env)) {
    if (/^DUGOUT_|^CODEX_THREAD_ID$|^CLAUDECODE$|^CLAUDE_CODE_ENTRYPOINT$/i.test(key)) delete env[key]
  }
  return env
}

export class Channel {
  private child
  private lines
  private closed: Promise<void>
  private failure?: Error
  private stderr = ''
  private signal: AbortSignal
  private abort: () => void
  private hardStop?: NodeJS.Timeout
  cancel?: () => void
  constructor(program: Program, args: string[], cwd: string, signal: AbortSignal) {
    signal.throwIfAborted()
    this.signal = signal
    const env = providerEnv()
    const proc = spawn(program.file, [...program.args, ...args], {
      cwd,
      env,
      windowsHide: true,
      stdio: 'pipe',
      shell: false,
    })
    this.child = proc
    this.lines = createInterface({ input: proc.stdout, crlfDelay: Infinity })
    this.closed = new Promise((resolve) => proc.once('close', () => resolve()))
    proc.once('error', (err) => {
      this.failure = err
    })
    proc.stdin.on('error', (err) => {
      this.failure = err
    })
    proc.stderr.setEncoding('utf8').on('data', (chunk) => {
      this.stderr = (this.stderr + chunk).slice(-4000)
    })
    this.abort = () => {
      if (this.cancel) this.cancel()
      else proc.kill()
      this.hardStop = setTimeout(() => {
        proc.kill('SIGKILL')
        // A descendant can keep the stdout pipe open after the provider exits.
        this.lines.close()
      }, 1500)
      this.hardStop.unref()
    }
    signal.addEventListener('abort', this.abort, { once: true })
  }
  send(data: Frame) {
    if (this.child.stdin.writable) this.child.stdin.write(JSON.stringify(data) + '\n')
  }
  request(id: number, method: string, params: unknown) {
    this.send({ jsonrpc: '2.0', id, method, params })
  }
  respond(frame: Frame, result: unknown) {
    this.send({ jsonrpc: '2.0', id: frame.id, result })
  }
  reject(frame: Frame) {
    this.send({ jsonrpc: '2.0', id: frame.id, error: { code: -32601, message: 'Unsupported request' } })
  }
  prompt(text: string) {
    this.child.stdin.end(text)
  }

  async *frames(): AsyncGenerator<Frame, never> {
    for await (const line of this.lines) {
      this.signal.throwIfAborted()
      if (!line.trim()) continue
      let frame: Frame
      try {
        frame = JSON.parse(line)
      } catch {
        throw new Error('The provider sent invalid JSON. Check your CLI version.')
      }
      if (frame.error && 'id' in frame && !frame.type)
        throw new Error(frame.error.message || 'Provider request failed.')
      yield frame
    }
    this.signal.throwIfAborted()
    if (this.failure) throw this.failure
    const diagnostic = this.stderr
      .replace(/\x1b\[[\d;]*m/g, '')
      .trim()
      .split('\n')
      .at(-1)
    throw new Error(
      'The provider closed before finishing.' +
        (diagnostic ? ' ' + diagnostic.slice(0, 500) : ' Check your CLI login.'),
    )
  }
  async close() {
    this.signal.removeEventListener('abort', this.abort)
    this.child.stdin.end()
    this.lines.close()
    await Promise.race([this.closed, delay(500, undefined, { ref: false })])
    clearTimeout(this.hardStop)
    if (this.child.exitCode == null && !this.child.signalCode) {
      this.child.kill('SIGKILL')
      await Promise.race([this.closed, delay(1500, undefined, { ref: false })])
    }
  }
}
