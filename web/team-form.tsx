import { useState, type FormEvent } from 'react'
import { Check, ChevronDown, ChevronRight, FolderPlus, GitBranch, Plus, X } from 'lucide-react'
import {
  providerNames,
  suggestHandle,
  type Provider,
  type Seat,
  type Workspace,
  type Project,
} from '../src/shared.ts'
import { useDesk } from './state.ts'
import { Avatar } from './art.tsx'
import { ModelPicker } from './model-picker.tsx'
import { brief, IconButton } from './ui.tsx'

type Member = { provider: Provider; handle: string; model: string; duties: string; named?: boolean }

// Prefer the model's own name over family, version and effort tokens. This is
// only a suggestion during setup. A manually edited handle always wins.
function nickname(model: string, provider: Provider) {
  const parts = model.toLowerCase().split(/[^a-z0-9]+/)
  const name = parts.find(
    (s) =>
      /^[a-z]/.test(s) &&
      !['gpt', 'claude', 'gemini', 'low', 'medium', 'high', 'xhigh', 'max'].includes(s),
  )
  return name || model.trim() || provider
}
type Seed = 'none' | 'all' | 'pins' | 'selected'
const choices: Provider[] = ['codex', 'claude', 'agy']
function tags(value: string) {
  return value
    .toLowerCase()
    .split(/[,\s#]+/)
    .filter(Boolean)
}

export function TeamForm({ joining, close }: { joining: boolean; close: () => void }) {
  const { room, hosts, act, standalone } = useDesk()
  const [name, setName] = useState('')
  const [demo, setDemo] = useState(standalone || (joining && !!room?.practice))
  const [machine, setMachine] = useState('local')
  const [project, setProject] = useState<Project>()
  const [mode, setMode] = useState<Workspace['mode']>('worktree')
  const [adding, setAdding] = useState(false)
  const [path, setPath] = useState('')
  const [members, setMembers] = useState<Member[]>([])
  const [picker, browse] = useState<number>()
  const [seed, setSeed] = useState<Seed>('none')
  const [picked, setPicked] = useState<number[]>([])
  const [context, setContext] = useState<Seat['context']>('addressed')
  const [busy, setBusy] = useState(false)
  const [warning, warn] = useState('')
  const host = hosts.find((h) => h.name === (demo ? 'practice' : machine))
  const existing = joining ? room?.seats || [] : []
  const locked = existing.find((s) => s.host === host?.name)?.workspace
  const current = locked
    ? host?.projects.find((p) => p.path === locked.path)
    : project || host?.projects[0]
  const canAdd = machine === 'local' && !demo && !locked
  const workspace = locked || { path: current?.path || '', mode: current?.git ? mode : 'folder' }
  const available = room?.messages.filter((m) => m.visibility === 'room') || []
  const count = available.filter(
    (m) =>
      seed === 'all' || (seed === 'pins' && m.pinned) || (seed === 'selected' && picked.includes(m.id)),
  ).length

  function reset() {
    browse(undefined)
    setMembers([])
    setAdding(false)
    setPath('')
    setProject(undefined)
    setMode('worktree')
    warn('')
  }
  function add(provider: Provider) {
    browse(undefined)
    const taken = [...existing, ...(joining ? [] : members)].map((s) => s.handle)
    const base =
      provider === 'demo'
        ? ['nova', 'moss', 'atlas', 'kit', 'pip', 'umi'].find((n) => !taken.includes(n)) || 'guest'
        : provider
    const member = { provider, model: '', handle: suggestHandle(base, taken), duties: '' }
    setMembers(joining ? [member] : [...members, member])
  }
  function edit(index: number, patch: Partial<Member>) {
    const member = members[index]
    if (patch.model !== undefined && !member.named) {
      const taken = [...existing, ...members.filter((_, i) => i !== index)].map((s) => s.handle)
      patch.handle = suggestHandle(nickname(patch.model, member.provider), taken)
    }
    setMembers(members.map((m, i) => (i === index ? { ...m, ...patch } : m)))
  }
  async function register() {
    if (busy) return
    setBusy(true)
    const response = await act({ type: 'project', path })
    setBusy(false)
    if (response?.project) {
      setProject(response.project)
      setAdding(false)
      setPath('')
      setMode('worktree')
      warn('')
    } else warn('Could not open this folder. Check the absolute path and try again.')
  }
  async function submit(e: FormEvent) {
    e.preventDefault()
    if (adding) return register()
    if (busy) return
    if (!host || !current) return warn('Choose a connected project.')
    if (joining && !members.length) return warn('Choose an agent first.')
    const used = new Set(['all', 'you', ...existing.map((s) => s.handle)])
    for (const m of members) {
      if (used.has(m.handle)) return warn('That handle is taken. Give each participant a unique handle.')
      used.add(m.handle)
      if (tags(m.duties).some((s) => !/^[a-z0-9][a-z0-9-]{0,30}$/.test(s)))
        return warn('Use letters, digits and hyphens for duties.')
    }
    const seats = members.map((m) => ({
      handle: m.handle,
      provider: m.provider,
      model: m.model,
      host: host.name,
      workspace,
      duties: tags(m.duties),
      context,
      seed: seed === 'selected' ? picked : seed,
    }))
    setBusy(true)
    const result = await act(
      joining ? { type: 'join', seat: seats[0] } : { type: 'create', name, practice: demo, seats },
    )
    setBusy(false)
    if (result) close()
    else warn('Check the participant settings and try again.')
  }
  return (
    <form className="team-form stack" onSubmit={submit}>
      {!joining && (
        <>
          <label>
            Room name
            <input
              data-focus
              required
              maxLength={90}
              placeholder="What are we working on?"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </label>
          {!standalone && (
            <div className="segmented">
              <button
                type="button"
                aria-pressed={!demo}
                onClick={() => {
                  if (demo) {
                    reset()
                    setDemo(false)
                  }
                }}
              >
                Live agents
              </button>
              <button
                type="button"
                aria-pressed={demo}
                onClick={() => {
                  if (!demo) {
                    reset()
                    setDemo(true)
                  }
                }}
              >
                Practice
              </button>
            </div>
          )}
        </>
      )}
      {!demo && (
        <>
          <div className="select-project">
            <label>
              Host
              <select
                value={machine}
                onChange={(e) => {
                  setMachine(e.target.value)
                  reset()
                }}
              >
                {hosts
                  .filter((h) => h.name !== 'practice')
                  .map((h) => (
                    <option value={h.name} key={h.name}>
                      {h.name === 'local' ? 'Local' : h.name}
                    </option>
                  ))}
              </select>
            </label>
            <label>
              Project
              <select
                value={current?.path || ''}
                title={current?.path}
                disabled={!!locked || adding}
                onChange={(e) => {
                  setProject(host?.projects.find((p) => p.path === e.target.value))
                  setMode('worktree')
                }}
              >
                {host?.projects.map((p) => (
                  <option key={p.path} value={p.path}>
                    {p.path}
                  </option>
                ))}
              </select>
            </label>
            {canAdd && (
              <IconButton label="Add local project" onClick={() => setAdding(!adding)}>
                {adding ? <X /> : <FolderPlus />}
              </IconButton>
            )}
          </div>
          {adding ? (
            <label>
              Local folder path
              <span className="path-field">
                <input
                  required
                  autoFocus
                  value={path}
                  onChange={(e) => setPath(e.target.value)}
                  placeholder="Absolute path to a trusted project"
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault()
                      void register()
                    }
                  }}
                />
                <button
                  type="button"
                  className="secondary"
                  onClick={register}
                  disabled={!path.trim() || busy}
                >
                  Add
                </button>
              </span>
            </label>
          ) : current?.git && !locked ? (
            <label className="checkbox">
              <input
                type="checkbox"
                checked={mode === 'worktree'}
                onChange={(e) => setMode(e.target.checked ? 'worktree' : 'folder')}
              />
              <span>
                Create a shared Git worktree
                <small>
                  Start at {current.branch || 'HEAD'} on first use. Uncommitted edits stay behind.
                </small>
              </span>
            </label>
          ) : (
            <div className="hint">
              <GitBranch size={15} />
              {locked
                ? 'Shares this room’s ' + locked.mode + ' on ' + machine + '.'
                : 'Participants will work directly in this folder.'}
            </div>
          )}
        </>
      )}
      <div>
        <div className="field-title">{joining ? 'Choose an agent' : 'Pick your team'}</div>
        <div className="provider-list">
          {(demo ? ['demo' as const] : choices).map((p) => (
            <button
              type="button"
              key={p}
              className="secondary"
              disabled={!host?.providers.includes(p)}
              title={host?.providers.includes(p) ? 'Add ' + providerNames[p] : 'Not found on this host'}
              onClick={() => add(p)}
            >
              <Plus />
              {p === 'demo' ? 'Practice agent' : providerNames[p]}
            </button>
          ))}
        </div>
        {!host?.providers.length ? (
          <p className="problem">
            No supported CLI found on this host. Install and sign in to a CLI or choose Practice.
          </p>
        ) : (
          <p className="hint">
            {demo
              ? 'Scripted replies with no access to files or model subscriptions.'
              : joining
                ? 'This session will stay on the selected host.'
                : 'Add the same provider more than once. Blank models use CLI defaults.'}
          </p>
        )}
      </div>
      {members.map((m, i) => (
        <div key={i} className="member-edit">
          <header>
            <Avatar name={m.handle} size={27} index={existing.length + i} />
            <strong>{providerNames[m.provider]}</strong>
            <IconButton
              label={'Remove ' + m.handle}
              onClick={() => {
                browse(undefined)
                setMembers(members.filter((_, j) => j !== i))
              }}
            >
              <X />
            </IconButton>
          </header>
          <div className="edit-fields">
            <label>
              Handle
              <input
                required
                pattern="[a-z0-9][a-z0-9\-]*"
                maxLength={31}
                value={m.handle}
                onChange={(e) =>
                  edit(i, { handle: e.target.value.toLowerCase().replace(/^@/, ''), named: true })
                }
              />
            </label>
            {!demo && (
              <div className="model-field">
                <label>
                  Model
                  <input
                    value={m.model}
                    placeholder="CLI default"
                    maxLength={120}
                    title={m.model || 'Use the CLI default or choose a model'}
                    onChange={(e) => edit(i, { model: e.target.value })}
                  />
                </label>
                <IconButton
                  label={'Browse ' + providerNames[m.provider] + ' models'}
                  aria-expanded={picker === i}
                  onClick={() => browse(picker === i ? undefined : i)}
                >
                  <ChevronDown size={16} />
                </IconButton>
              </div>
            )}
            <label>
              Duties
              <input
                value={m.duties}
                placeholder="Optional"
                onChange={(e) => edit(i, { duties: e.target.value })}
              />
            </label>
          </div>
          {picker === i && m.provider !== 'demo' && (
            <ModelPicker
              key={m.provider + machine}
              host={machine}
              provider={m.provider}
              value={m.model}
              pick={(id) => {
                edit(i, { model: id })
                browse(undefined)
              }}
              close={() => browse(undefined)}
            />
          )}
        </div>
      ))}
      {joining && (
        <>
          <label>
            Share earlier messages
            <select value={seed} onChange={(e) => setSeed(e.target.value as Seed)}>
              <option value="none">Start fresh</option>
              <option value="pins">Pinned messages</option>
              <option value="selected">Choose messages…</option>
              <option value="all">All room-visible messages</option>
            </select>
          </label>
          {seed === 'selected' && (
            <div className="seed-list">
              {available.map((m) => (
                <label key={m.id} className="checkbox">
                  <input
                    type="checkbox"
                    checked={picked.includes(m.id)}
                    onChange={() =>
                      setPicked(
                        picked.includes(m.id) ? picked.filter((n) => n !== m.id) : [...picked, m.id],
                      )
                    }
                  />
                  <span>
                    #{m.id} · {m.from}
                    <small>{brief(m.body, 135)}</small>
                  </span>
                </label>
              ))}
              {!available.length && <p>No room-visible messages yet.</p>}
            </div>
          )}
          <p className="hint">
            {count} earlier message{count === 1 ? '' : 's'} available on first request. Direct messages
            stay out. Joining won’t wake this agent.
          </p>
          <label>
            Include with future requests
            <select value={context} onChange={(e) => setContext(e.target.value as Seat['context'])}>
              <option value="addressed">Only addressed messages</option>
              <option value="pins">Also new pins</option>
              <option value="room">All visible messages</option>
            </select>
          </label>
        </>
      )}
      {!demo && (
        <p className="hint">
          Use trusted projects. Live turns use local CLI credentials and may edit files or run commands
          under the provider’s permissions.
        </p>
      )}
      {warning && (
        <p className="problem" role="alert">
          {warning}
        </p>
      )}
      <footer className="actions">
        <button type="button" className="secondary" onClick={close}>
          Cancel
        </button>
        <button
          type="submit"
          className="primary"
          disabled={busy || adding || (!joining && !name.trim()) || !members.length}
        >
          {joining ? (
            <>
              <Check />
              Add to room
            </>
          ) : (
            <>
              Create room
              <ChevronRight />
            </>
          )}
        </button>
      </footer>
    </form>
  )
}
