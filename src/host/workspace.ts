import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdir, realpath, stat } from 'node:fs/promises'
import { dirname, isAbsolute, join, resolve } from 'node:path'
import { promisify } from 'node:util'
import type { Changes, Project, Workspace } from '../shared.ts'

const exec = promisify(execFile)
async function git(cwd: string, ...args: string[]) {
  const { stdout } = await exec('git', ['-C', cwd, ...args], {
    windowsHide: true,
    timeout: 30000,
    env: { ...process.env, GIT_TERMINAL_PROMPT: '0' },
  })
  return stdout.trim()
}

export async function projectAt(directory: string): Promise<Project> {
  const path = await realpath(resolve(directory))
  if (!(await stat(path)).isDirectory()) throw new Error('Select a directory.')
  try {
    const root = await realpath(await git(path, 'rev-parse', '--show-toplevel'))
    if (root !== path) return { path, git: false }
    const branch = await git(path, 'rev-parse', '--abbrev-ref', 'HEAD')
    return { path, git: true, branch }
  } catch {
    return { path, git: false }
  }
}

export class Workspaces {
  root: string
  projects: Project[]
  private preparing = new Map<string, Promise<string>>()
  constructor(root: string, projects: Project[]) {
    this.root = root
    this.projects = projects
  }

  /** Worktree creation must be serialized when a team receives its first broadcast. */
  async open(room: string, workspace: Workspace, existingOnly = false) {
    if (!/^[a-f0-9-]{36}$/.test(room)) throw new Error('Invalid room ID.')
    const project = this.projects.find((p) => p.path === workspace.path)
    if (!project || !isAbsolute(project.path))
      throw new Error('This project is not registered on the host.')
    if ((await realpath(project.path)) !== project.path) throw new Error('The project path changed.')
    if (workspace.mode === 'folder') return project.path
    if (!project.git) throw new Error('Choose a Git root with at least one commit.')
    if (existingOnly && !existsSync(join(this.root, 'worktrees', room)))
      throw new Error('This worktree is no longer on disk.')
    const key = room + ':' + project.path
    const wait = this.preparing.get(key)
    if (wait) return wait
    const work = this.worktree(room, project.path, existingOnly)
    this.preparing.set(key, work)
    try {
      return await work
    } finally {
      this.preparing.delete(key)
    }
  }

  /** Explicit human request only. No arbitrary paths, external diff helpers or untracked file contents. */
  async inspect(room: string, workspace: Workspace): Promise<Changes> {
    const cwd = await this.open(room, workspace, true)
    const empty = { cwd, status: [], diff: '', truncated: false }
    if (!this.projects.find((p) => p.path === workspace.path)?.git) return empty
    if ((await realpath(await git(cwd, 'rev-parse', '--show-toplevel'))) !== (await realpath(cwd)))
      throw new Error('This workspace no longer points to the original Git root.')
    const read = async (limit: number, ...args: string[]) => {
      try {
        const { stdout } = await exec(
          'git',
          [
            '--no-optional-locks',
            '-c',
            'core.quotePath=false',
            '-c',
            'core.fsmonitor=false',
            '-C',
            cwd,
            ...args,
          ],
          { windowsHide: true, timeout: 12000, maxBuffer: limit },
        )
        return { text: stdout, partial: false }
      } catch (error) {
        const result = error as { code: string; stdout: string }
        if (result.code !== 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER') throw error
        return { text: result.stdout.slice(0, limit), partial: true }
      }
    }
    const [branch, head, files, patch] = await Promise.all([
      git(cwd, 'rev-parse', '--abbrev-ref', 'HEAD'),
      git(cwd, 'rev-parse', '--short', 'HEAD'),
      read(48000, 'status', '--porcelain=v1', '--no-renames', '--untracked-files=normal'),
      read(196608, 'diff', '--no-color', '--no-ext-diff', '--no-textconv', '--no-renames', 'HEAD', '--'),
    ])
    return {
      cwd,
      branch,
      head,
      status: files.text.split(/\r?\n/).filter(Boolean),
      diff: patch.text,
      truncated: files.partial || patch.partial,
    }
  }

  private async worktree(room: string, path: string, existingOnly: boolean) {
    const directory = join(this.root, 'worktrees', room)
    const branch = 'dugout/' + room.slice(0, 12)
    if (!existsSync(directory)) {
      if (existingOnly) throw new Error('Worktree unavailable.')
      await mkdir(dirname(directory), { recursive: true, mode: 0o700 })
      await git(path, 'worktree', 'add', '-b', branch, directory, 'HEAD')
    }
    const common = (cwd: string) =>
      git(cwd, 'rev-parse', '--path-format=absolute', '--git-common-dir').then((p) => realpath(p))
    if (
      (await common(directory)) !== (await common(path)) ||
      (await realpath(await git(directory, 'rev-parse', '--show-toplevel'))) !==
        (await realpath(directory))
    ) {
      throw new Error('The room directory does not belong to this Git repository.')
    }
    return directory
  }
}
