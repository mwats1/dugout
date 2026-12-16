import type { Project } from '../shared.ts'
import type { Runner } from '../runner.ts'
import { locate, type Program } from './process.ts'
import { Workspaces } from './workspace.ts'
import { openBridge } from './bridge.ts'
import { codex } from './codex.ts'
import { modelCatalog } from './models.ts'
import { claude } from './claude.ts'
import { agy } from './agy.ts'

const adapters = { codex, claude, agy }
type CLI = keyof typeof adapters
type Programs = Partial<Record<CLI, Program>>

export function installed(): Programs {
  return { codex: locate('codex'), claude: locate('claude'), agy: locate('agy') }
}

export function localHost(
  name: string,
  home: string,
  projects: Project[],
  programs: Programs = installed(),
): Runner {
  const workspaces = new Workspaces(home, projects)
  const providers = (Object.keys(adapters) as CLI[]).filter((key) => programs[key])
  return {
    info: { name, projects, providers },
    models: modelCatalog(programs),
    inspect: (room, workspace) => workspaces.inspect(room, workspace),
    async run(job, io) {
      const { provider } = job
      if (provider === 'demo' || !programs[provider])
        throw new Error('CLI unavailable. Check the host PATH and restart it.')
      io.activity('Opening workspace')
      const cwd = await workspaces.open(job.room, job.workspace)
      io.signal.throwIfAborted()
      const bridge = await openBridge(io, provider === 'claude')
      try {
        io.activity(job.session ? 'Resuming session' : 'Starting session')
        const guarded = {
          ...io,
          ready: (session: string, actual: string) => {
            if (!session || (job.session && job.session !== session))
              throw new Error('Provider returned a different session ID.')
            io.ready(session, actual)
          },
        }
        return await adapters[provider](programs[provider], job, cwd, bridge.config, guarded)
      } finally {
        bridge.close()
      }
    },
  }
}
