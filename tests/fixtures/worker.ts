import { connectHost } from '../../src/host/link.ts'
import { roomTool } from '../../src/schema.ts'

const socket = connectHost(
  process.argv[2],
  process.env.DUGOUT_HOST_TOKEN!,
  {
    info: { name: 'spare', projects: [{ path: 'sample', git: false }], providers: ['agy'] },
    async models() {
      return [{ id: 'vendor-1', label: 'Sample on spare' }]
    },
    async inspect(_room, workspace) {
      return {
        cwd: workspace.path,
        branch: 'main',
        head: 'abc123',
        status: [' M notes.md'],
        diff: '+example',
        truncated: false,
      }
    },
    async run(job, io) {
      io.ready(job.session || 'remote-session', 'sample')
      io.activity('Reading project')
      if (job.prompt.includes('Block'))
        return new Promise((resolve) => io.signal.addEventListener('abort', () => resolve('discard')))
      if (!job.session) {
        const roster = (await io.tool(roomTool.parse({ name: 'room_roster', input: {} }))) as unknown[]
        if (roster.length !== 2) throw new Error('Incorrect roster')
        const granted = await io.permission('Allow test?', 'Sample operation on spare')
        if (!granted) throw new Error('Declined')
        await io.tool(roomTool.parse({ name: 'room_post', input: { to: ['@red'], body: 'Follow up?' } }))
        return ''
      }
      return 'Follow-up in ' + job.session
    },
  },
  () => process.send?.('ready'),
)
socket.on('error', () => socket.terminate())
socket.once('close', () => process.disconnect?.())
process.on('message', (m) => {
  if (m === 'stop') socket.close()
})
process.once('disconnect', () => socket.terminate())
