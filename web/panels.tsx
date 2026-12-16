import { useEffect, useState } from 'react'
import {
  Archive,
  ArchiveRestore,
  ArrowLeft,
  ArrowUpRight,
  Bookmark,
  Check,
  ChevronDown,
  ChevronRight,
  CircleHelp,
  Ellipsis,
  FileDown,
  FlaskConical,
  FolderGit2,
  GitBranch,
  Inbox,
  Menu,
  MessageCircle,
  Moon,
  PanelRight,
  Pause,
  PenLine,
  Play,
  Plus,
  Search,
  Square,
  StepForward,
  Sun,
  UserPlus,
  X,
} from 'lucide-react'
import { Avatar, Ballpark, Brand } from './art.tsx'
import {
  AUTO_PAUSE,
  allowed,
  displayName,
  lineup,
  mailbox,
  nextPacket,
  providerNames,
  type Seat,
  type Room,
  type Message,
} from '../src/shared.ts'
import { useDesk, useRoom } from './state.ts'
import { basename, brief, Clock, IconButton, Option, Pop } from './ui.tsx'

function save(room: Room) {
  const body = [
    '# ' + room.name,
    ...room.messages.map((m) =>
      [
        '## @' +
          m.from +
          (m.to.length ? ' → ' + m.to.join(', ') : '') +
          '  ·  ' +
          new Date(m.at).toISOString(),
        [m.visibility, m.pinned ? 'pinned' : '', m.question ? 'question' : '']
          .filter(Boolean)
          .join(' · '),
        m.body,
      ].join('\n\n'),
    ),
  ].join('\n\n')
  const link = document.createElement('a')
  link.href = URL.createObjectURL(new Blob([body], { type: 'text/markdown' }))
  link.download = 'dugout-' + room.name.replace(/[^a-z0-9]/gi, '-') + '.md'
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 1000)
}

export function Rail({ dark, toggle, close }: { dark: boolean; toggle: () => void; close: () => void }) {
  const { rooms, room, select, connected, open, hosts, standalone } = useDesk()
  const [archive, setArchive] = useState(false)
  const archived = rooms.filter((r) => r.archived)
  const hostCount = hosts.filter((h) => h.name !== 'practice').length
  const item = (r: (typeof rooms)[number]) => (
    <button
      className={`rail-room ${room?.id === r.id ? 'selected' : ''}`}
      title={r.name}
      key={r.id}
      onClick={() => select(r.id)}
      aria-current={r.id === room?.id ? 'page' : undefined}
    >
      {r.paused ? <Pause /> : r.practice ? <FlaskConical /> : <MessageCircle />}
      <span>{r.name}</span>
      {r.attention ? (
        <b className="unread">{r.attention}</b>
      ) : r.active > 0 ? (
        <i className="dot working" />
      ) : null}
    </button>
  )
  return (
    <nav className="rail" aria-label="Rooms">
      <header>
        <Brand />
        <IconButton label="Close navigation" className="mobile" onClick={close}>
          <X />
        </IconButton>
      </header>
      <button className="new-room" onClick={() => open('create')}>
        <Plus />
        New room
      </button>
      <button className="rail-search" onClick={() => open('search')}>
        <Search />
        Search<kbd>{navigator.platform.includes('Mac') ? '⌘' : 'Ctrl '}K</kbd>
      </button>
      <div className="room-list">
        <div className="rail-heading">Rooms</div>
        {rooms.filter((r) => !r.archived).map(item)}
        <button className="archive-row" onClick={() => setArchive(!archive)} aria-expanded={archive}>
          <Archive />
          Archived<span>{archived.length || ''}</span>
          {archive ? <ChevronDown /> : <ChevronRight />}
        </button>
        {archive && (archived.length ? archived.map(item) : <small>No archived rooms</small>)}
      </div>
      <Ballpark />
      <footer>
        <button
          className="connection"
          title={standalone ? 'Offline practice' : 'Host connections'}
          onClick={() => open(standalone ? 'guide' : 'hosts')}
        >
          <i className={'dot ' + (connected ? 'online' : '')} />
          {standalone
            ? 'Offline practice'
            : connected
              ? hostCount === 1
                ? 'Local host'
                : hostCount + ' hosts'
              : 'Offline'}
        </button>
        <IconButton label={dark ? 'Light theme' : 'Dark theme'} onClick={toggle}>
          {dark ? <Sun /> : <Moon />}
        </IconButton>
        <IconButton label="Dugout guide" onClick={() => open('guide')}>
          <CircleHelp />
        </IconButton>
      </footer>
    </nav>
  )
}

export function TopBar({ left, right }: { left: () => void; right: () => void }) {
  const { room: r, open, act, hosts, live } = useRoom()
  const ready = r.seats.some(
    (s) => !s.paused && hosts.some((h) => h.name === s.host) && mailbox(r, s).pending.length,
  )
  return (
    <header className="topbar">
      <IconButton className="mobile" label="Show rooms" onClick={left}>
        <Menu />
      </IconButton>
      <h1 title={r.name}>{r.name}</h1>
      {r.practice && (
        <button
          className="sample"
          onClick={() => open('guide')}
          title="Practice room with scripted participants"
        >
          <FlaskConical />
          Practice
        </button>
      )}
      <div className="pace">
        {r.archived ? (
          <button className="secondary" onClick={() => act({ type: 'archive', value: false })}>
            <ArchiveRestore />
            Restore
          </button>
        ) : (
          <>
            {r.paused && (
              <button
                aria-label="Step"
                className="secondary"
                disabled={!ready || !!live.length}
                title="Let one participant take one turn"
                onClick={() => act({ type: 'step' })}
              >
                <StepForward />
                Step
              </button>
            )}
            <button
              aria-label={r.paused ? 'Resume room' : 'Pause room'}
              className={r.paused ? 'primary' : 'secondary'}
              title={r.paused ? 'Resume queued turns' : 'Let running turns finish and hold new ones'}
              onClick={() => act({ type: 'pause', value: !r.paused })}
            >
              {r.paused ? <Play /> : <Pause />}
              <span>{r.paused ? 'Resume' : 'Pause'}</span>
            </button>
          </>
        )}
        <Pop label="Room options" trigger={<Ellipsis />} align="right" className="icon">
          {(close) => (
            <>
              <Option
                title="Search"
                icon={<Search />}
                onClick={() => {
                  close()
                  open('search')
                }}
              />
              {!r.practice && (
                <Option
                  title="View changes"
                  icon={<GitBranch />}
                  onClick={() => {
                    close()
                    open('changes')
                  }}
                />
              )}
              {!r.archived && (
                <Option
                  title="Rename room"
                  icon={<PenLine />}
                  onClick={() => {
                    close()
                    open('rename')
                  }}
                />
              )}
              <Option
                title="Export Markdown"
                detail="Includes direct messages"
                icon={<FileDown />}
                onClick={() => {
                  close()
                  save(r)
                }}
              />
              {!r.archived && (
                <Option
                  title="Archive room"
                  icon={<Archive />}
                  onClick={() => {
                    close()
                    open('archive')
                  }}
                />
              )}
            </>
          )}
        </Pop>
        <IconButton label="Toggle lineup" onClick={right}>
          <PanelRight />
        </IconButton>
      </div>
    </header>
  )
}

function SeatRow({ seat: s, index }: { seat: Seat; index: number }) {
  const { room, hosts, inspect, live, act, permissions } = useRoom()
  const active = live.find((x) => x.handle === s.handle)
  const pending = mailbox(room, s).pending.length
  const offline = !hosts.some((h) => h.name === s.host)
  const waiting = permissions.some((x) => x.handle === s.handle)
  const status = s.benched
    ? 'Benched'
    : waiting
      ? 'Approval'
      : s.error
        ? 'Check turn'
        : active
          ? 'Working'
          : s.paused
            ? 'Paused'
            : offline
              ? 'Offline'
              : pending
                ? 'Queued'
                : 'Idle'
  return (
    <div className="seat-row">
      <button
        className="person"
        onClick={() => inspect(s.handle)}
        title={'Inspect ' + s.handle + ' inbox'}
      >
        <div className="portrait">
          <Avatar name={s.handle} index={index} size={38} />
          <i
            className={
              'dot ' +
              (waiting || s.error ? 'amber' : active ? 'working' : s.paused || offline ? '' : 'online')
            }
          />
        </div>
        <span className="seat-copy">
          <span className="person-name">
            {displayName(s.handle)}{' '}
            {s.duties.length > 0 && (
              <span className="duty" title={s.duties.join(', ')}>
                #{s.duties[0]}
              </span>
            )}
          </span>
          <small>
            {s.provider === 'demo' ? 'Practice' : s.model || providerNames[s.provider]} · {status}
            {pending ? ' · ' + pending : ''}
          </small>
        </span>
        <span className="sr">Inspect inbox</span>
      </button>
      {!room.archived && !s.benched && (
        <IconButton
          label={(s.paused ? 'Resume ' : 'Pause ') + s.handle}
          onClick={() => act({ type: 'seat', handle: s.handle, paused: !s.paused })}
        >
          {s.paused ? <Play /> : <Pause />}
        </IconButton>
      )}
    </div>
  )
}

function WorkspaceList() {
  const { room, hosts, open } = useRoom()
  const spaces = room.seats.filter((s, i, a) => a.findIndex((t) => s.host === t.host) === i)
  if (!spaces.length) return null
  return (
    <section className="workspace">
      <div className="eyebrow">Workspace</div>
      {spaces.map((s) => (
        <button
          key={s.host}
          className="project-card"
          title={s.cwd || s.workspace.path}
          onClick={() => open(room.practice ? 'guide' : 'changes', undefined, s.host)}
        >
          <span className="project-icon">
            {room.practice ? (
              <FlaskConical />
            ) : s.workspace.mode === 'worktree' ? (
              <GitBranch />
            ) : (
              <FolderGit2 />
            )}
          </span>
          <span>
            <strong>{basename(s.workspace.path)}</strong>
            <small>
              {room.practice
                ? 'Scripted · No API calls'
                : s.host +
                  ' · ' +
                  (hosts.find((h) => h.name === s.host)
                    ? s.workspace.mode === 'worktree'
                      ? 'Shared worktree'
                      : 'Current folder'
                    : 'Offline')}
            </small>
          </span>
          <ArrowUpRight />
        </button>
      ))}
    </section>
  )
}

function Peek({ m }: { m: Message }) {
  const { jump } = useRoom()
  return (
    <button className="peek" onClick={() => jump(m.id)}>
      <small>
        #{m.id} · {displayName(m.from)} <Clock at={m.at} />
      </small>
      {brief(m.body)}
    </button>
  )
}

function InboxView({ s }: { s: Seat }) {
  const { room, act, compose, live, hosts } = useRoom()
  const [tab, setTab] = useState('Inbox')
  const [tags, setTags] = useState(s.duties.join(', '))
  const [context, setContext] = useState(s.context)
  const { pending, seen } = mailbox(room, s)
  const packet = nextPacket(room, s)
  const turns = room.turns.filter((t) => t.handle === s.handle)
  const online = hosts.some((h) => h.name === s.host)
  const now = live.find((x) => x.handle === s.handle)
  const config = room.seats.findIndex((seat) => seat.handle === s.handle)
  const readable = room.messages.filter(
    (m) => allowed(s, m) && !seen.has(m.id) && m.from !== s.handle && !pending.includes(m.id),
  )
  useEffect(() => {
    setTags(s.duties.join(', '))
    setContext(s.context)
  }, [s.duties.join(','), s.context])
  return (
    <div className="inbox-view">
      <div className="profile">
        <Avatar name={s.handle} index={config} size={46} />
        <div>
          <h3>@{s.handle}</h3>
          <small>
            {room.practice
              ? 'Scripted teammate'
              : (s.model || providerNames[s.provider]) + ' · ' + s.host}
          </small>
        </div>
      </div>
      {s.benched && !room.archived && (
        <>
          <button
            className="secondary"
            onClick={() => act({ type: 'bench', handle: s.handle, value: false })}
          >
            Return to lineup
          </button>
          <p className="hint">
            Benched participants receive no new requests. Returning leaves this inbox paused.
          </p>
        </>
      )}
      {!room.archived && !s.benched && (
        <div className="actions compact">
          <button className="secondary" onClick={() => compose({ to: ['@' + s.handle] })}>
            <MessageCircle />
            Message
          </button>
          <button
            className="secondary"
            onClick={() => act({ type: 'seat', handle: s.handle, paused: !s.paused })}
          >
            {s.paused ? <Play /> : <Pause />}
            {s.paused ? 'Resume' : 'Pause'}
          </button>
        </div>
      )}
      {now && (
        <div className="inline-status">
          <i className="dot working" />
          {now.status}
          <IconButton label="Stop current turn" onClick={() => act({ type: 'stop', handle: s.handle })}>
            <Square />
          </IconButton>
        </div>
      )}
      {!online && <p className="hint">Host offline. Requests will wait here.</p>}
      {s.error && <p className="problem">{s.error}</p>}
      <div className="tabs">
        {['Inbox', 'Turns', 'Settings'].map((t) => (
          <button key={t} aria-pressed={tab === t} onClick={() => setTab(t)}>
            {t}
          </button>
        ))}
      </div>
      {tab === 'Inbox' && (
        <>
          <div className="eyebrow">
            <Inbox />
            Waiting · {pending.length}
          </div>
          {!pending.length && <p className="hint">No requests waiting.</p>}
          {pending.map((id) => (
            <div className="queue-entry" key={id}>
              <Peek m={room.messages[id - 1]} />
              {!room.archived && (
                <IconButton
                  label={`Dismiss request ${id}`}
                  onClick={() => act({ type: 'dismiss', handle: s.handle, id, value: true })}
                >
                  <X />
                </IconButton>
              )}
            </div>
          ))}
          {!!s.dismissed?.length && (
            <details>
              <summary>Dismissed · {s.dismissed.length}</summary>
              <p className="hint">Messages stay in history. Restoring a request queues it again.</p>
              {s.dismissed.map((id) => (
                <div className="queue-entry" key={id}>
                  <Peek m={room.messages[id - 1]} />
                  {!room.archived && (
                    <IconButton
                      label={`Restore request ${id}`}
                      onClick={() => act({ type: 'dismiss', handle: s.handle, id, value: false })}
                    >
                      <ArchiveRestore />
                    </IconButton>
                  )}
                </div>
              ))}
            </details>
          )}
          {room.paused && !room.archived && !!pending.length && (
            <button
              className="secondary"
              disabled={!online || s.paused || !!live.length}
              onClick={() => act({ type: 'step', handle: s.handle })}
            >
              <StepForward />
              Step @{s.handle}
            </button>
          )}
          <div className="eyebrow">Next background · {packet.background.length}</div>
          {packet.background.map((id) => (
            <Peek key={id} m={room.messages[id - 1]} />
          ))}
          {!packet.background.length && (
            <p className="hint">No extra messages will travel with the next request.</p>
          )}
          <details>
            <summary>Delivered · {seen.size}</summary>
            {[...seen]
              .sort((a, b) => b - a)
              .map((n) => (
                <Peek key={n} m={room.messages[n - 1]} />
              ))}
          </details>
          <details>
            <summary>Available to retrieve · {readable.length}</summary>
            {readable.map((m) => (
              <Peek key={m.id} m={m} />
            ))}
          </details>
        </>
      )}
      {tab === 'Turns' && (
        <>
          <div className="eyebrow">Provider session</div>
          <code className="path">{s.session || 'Starts on first request'}</code>
          {!turns.length && <p className="hint">No turns yet.</p>}
          {turns.toReversed().map((t, i) => (
            <details key={t.id} open={i === 0}>
              <summary>
                Turn {turns.length - i} · {t.status} <Clock at={t.start} />
              </summary>
              {t.error && <p className="problem">{t.error}</p>}
              <small>Inbox</small>
              {t.inbox.map((n) => (
                <Peek key={n} m={room.messages[n - 1]} />
              ))}
              {!!t.background.length && <small>Background</small>}
              {t.background.map((n) => (
                <Peek key={n} m={room.messages[n - 1]} />
              ))}
              {!!t.history.length && <small>Retrieved via history</small>}
              {t.history.map((n) => (
                <Peek key={n} m={room.messages[n - 1]} />
              ))}
              {t.activity.map((v, i) => (
                <p key={i} className="activity">
                  {v}
                </p>
              ))}
            </details>
          ))}
        </>
      )}
      {tab === 'Settings' && (
        <form
          className="stack"
          onSubmit={async (e) => {
            e.preventDefault()
            if (
              await act({
                type: 'seat',
                handle: s.handle,
                duties: tags
                  .toLowerCase()
                  .split(/[,\s#]+/)
                  .filter(Boolean),
                context,
              })
            )
              setTab('Inbox')
          }}
        >
          <label>
            Duties
            <input value={tags} placeholder="build, review" onChange={(e) => setTags(e.target.value)} />
          </label>
          <label>
            Include with future requests
            <select value={context} onChange={(e) => setContext(e.target.value as Seat['context'])}>
              <option value="addressed">Only addressed messages</option>
              <option value="pins">Also new pins</option>
              <option value="room">All visible messages</option>
            </select>
          </label>
          <p className="hint">
            Only addressed requests wake this session. Other room messages can be retrieved on demand.
          </p>
          <label>
            Workspace<code className="path">{s.cwd || s.workspace.path}</code>
          </label>
          <button className="primary" disabled={room.archived}>
            <Check />
            Save changes
          </button>
          {!room.archived && !s.benched && (
            <div className="bench-action">
              <button
                type="button"
                disabled={!!now}
                className="secondary"
                onClick={() => act({ type: 'bench', handle: s.handle, value: true })}
              >
                Bench participant
              </button>
              <p className="hint">
                Take this handle out of routing. You can bring the same session back later.
              </p>
            </div>
          )}
        </form>
      )}
    </div>
  )
}

export function Lineup({ seat, back, close }: { seat?: string; back: () => void; close: () => void }) {
  const { room, open, jump, act } = useRoom()
  const selected = room.seats.find((s) => s.handle === seat)
  const pins = room.messages.filter((m) => m.pinned)
  return (
    <aside className="lineup" aria-label="Lineup">
      <header>
        {selected ? (
          <button className="back" onClick={back}>
            <ArrowLeft />
            Lineup
          </button>
        ) : (
          <>
            <h2>Lineup</h2>
            <span className="count">{lineup(room).length}</span>
          </>
        )}
        {!room.archived && !selected && (
          <IconButton label="Invite to lineup" onClick={() => open('join')}>
            <UserPlus />
          </IconButton>
        )}
        <IconButton label="Close lineup" className="tablet" onClick={close}>
          <X />
        </IconButton>
      </header>
      {selected ? (
        <InboxView s={selected} key={selected.handle} />
      ) : (
        <>
          <section className="team">
            {room.seats.map((s, i) => !s.benched && <SeatRow key={s.handle} seat={s} index={i} />)}
            {room.seats.some((s) => s.benched) && (
              <details className="bench">
                <summary>Bench · {room.seats.length - lineup(room).length}</summary>
                {room.seats.map((s, i) => s.benched && <SeatRow key={s.handle} seat={s} index={i} />)}
              </details>
            )}
            {!room.archived && (
              <button className="invite" onClick={() => open('join')}>
                <Plus />
                Add participant
              </button>
            )}
          </section>
          {room.paused && !room.archived && (
            <section>
              <strong>Room paused</strong>
              <p className="hint">
                {room.turnsSinceHuman >= AUTO_PAUSE ? 'Turn limit reached. ' : ''}Use Step to run a
                single inbox. Resume resets the {AUTO_PAUSE}-turn limit.
              </p>
            </section>
          )}
          <section className="pins">
            <div className="eyebrow">
              <Bookmark />
              Pins<span>{pins.length}</span>
            </div>
            {!pins.length && <p className="hint">Pin a decision to keep it handy for newcomers.</p>}
            {pins.toReversed().map((m) => (
              <div key={m.id} className="pin-card">
                <button onClick={() => jump(m.id)}>
                  <span>
                    <Avatar
                      name={m.from}
                      index={Math.max(
                        0,
                        room.seats.findIndex((s) => s.handle === m.from),
                      )}
                      size={21}
                    />
                    {displayName(m.from)}
                  </span>
                  {brief(m.body, 154)}
                </button>
                {!room.archived && (
                  <IconButton label="Unpin" onClick={() => act({ type: 'pin', id: m.id, value: false })}>
                    <X />
                  </IconButton>
                )}
              </div>
            ))}
          </section>
          <WorkspaceList />
        </>
      )}
    </aside>
  )
}
