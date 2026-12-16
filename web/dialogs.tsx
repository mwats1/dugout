import { useState } from 'react'
import {
  ArrowRight,
  Check,
  ChevronRight,
  Copy,
  CornerDownRight,
  FlaskConical,
  GitCompareArrows,
  MessageCircle,
  Monitor,
  Search,
} from 'lucide-react'
import { allowed, delivered, displayName, providerNames, type Message } from '../src/shared.ts'
import { useDesk, useRoom, type Modal } from './state.ts'
import { ChangeView } from './changes.tsx'
import { TeamForm } from './team-form.tsx'
import { brief, Clock, Dialog, IconButton } from './ui.tsx'
import { Avatar } from './art.tsx'
import { MessageBody } from './markdown.tsx'

function Guide() {
  const { act, open, standalone } = useDesk()
  return (
    <div className="guide stack">
      {standalone && (
        <p className="tip">
          This standalone file uses scripted teammates and keeps practice rooms in this tab. Run the full
          Dugout app to connect coding agents and real projects.
        </p>
      )}
      <p>
        One problem, one room. Each handle keeps its own provider session across turns. Roles are
        optional and can change.
      </p>
      <div className="tip">
        <strong>Try a handoff</strong>
        <p>
          In Smarter shuffle, pause the room and answer Atlas. Step once to see the patch. Step again to
          hear from the holder of <code>#review</code>.
        </p>
      </div>
      <h3>Who gets the message?</h3>
      <p>
        The picker sets who takes a turn. Start with a <code>@handle</code> or <code>#duty</code> to
        route by mention. Manual picks override the text. Pick Quiet note to save a thought without
        waking anyone.
      </p>
      <p>
        <strong>Room</strong> lets teammates retrieve the message. <strong>Direct</strong> limits
        delivery to recipients and the human. <strong>Independent</strong> gives each recipient a
        separate answer visible to you. Agents keep prior context and share project files.
      </p>
      <h3>See what arrived</h3>
      <p>
        Choose a name in the lineup to inspect inboxes, turns and settings. Hover a message or focus its
        actions for delivery details. Pin a decision for future arrivals.
      </p>
      <h3>Take a breather</h3>
      <p>
        Pause holds new turns. Step runs one waiting inbox while paused. Interrupt asks the running CLI
        to stop first. Work already written to disk stays there.
      </p>
      <div className="keys">
        <kbd>Ctrl / ⌘ K</kbd> Search <kbd>Alt N</kbd> New room <kbd>/</kbd> Write <kbd>?</kbd> Guide
      </div>
      <footer className="actions">
        <button className="secondary" onClick={() => act({ type: 'example' })}>
          <FlaskConical />
          Fresh example
        </button>
        <button className="primary" onClick={() => open('create')}>
          New room
          <ArrowRight />
        </button>
      </footer>
    </div>
  )
}

function SearchBox() {
  const { room, rooms, jump, select } = useDesk()
  const [q, set] = useState('')
  const query = q.trim().toLowerCase()
  const matches = rooms.filter((r) => r.name.toLowerCase().includes(query))
  const msgs =
    room?.messages
      .filter((m) => [m.body, '@' + m.from, ...m.to].some((s) => s.toLowerCase().includes(query)))
      .toReversed() || []
  return (
    <div className="stack">
      <label className="search-input">
        <Search size={17} />
        <input
          aria-label="Search"
          data-focus
          value={q}
          placeholder="Room name or message in this room"
          onChange={(e) => set(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              if (matches.length) select(matches[0].id)
              else if (msgs.length) jump(msgs[0].id)
            }
          }}
        />
      </label>
      <div className="search-results">
        {!!matches.length && <div className="eyebrow">Rooms</div>}
        {matches.map((r) => (
          <button key={r.id} onClick={() => select(r.id)}>
            <MessageCircle />
            {r.name}
            {r.archived ? ' · Archived' : ''}
            <ChevronRight />
          </button>
        ))}
        {!!msgs.length && <div className="eyebrow">In {room?.name}</div>}
        {msgs.map((m) => (
          <button key={m.id} onClick={() => jump(m.id)}>
            <CornerDownRight />
            <span>
              <strong>{displayName(m.from)}</strong> {brief(m.body, 135)}
            </span>
          </button>
        ))}
        {!msgs.length && !matches.length && <p>No matches.</p>}
      </div>
    </div>
  )
}

function Hosts() {
  const { hosts, room, toast } = useDesk()
  return (
    <div className="stack host-list">
      {hosts
        .filter((h) => h.name !== 'practice')
        .map((h) => (
          <section key={h.name}>
            <h3>
              <Monitor size={17} />
              {h.name}
              <i className="dot online" />
            </h3>
            <p>{h.providers.map((p) => providerNames[p]).join(' · ') || 'No supported CLI detected'}</p>
            {h.projects.map((project) => (
              <code className="path" key={project.path}>
                {project.path}
              </code>
            ))}
          </section>
        ))}
      {room &&
        !room.practice &&
        room.seats
          .filter((s, i, a) => a.findIndex((v) => v.host === s.host) === i)
          .map((s) => {
            const path = room.seats.find((v) => v.host === s.host && v.cwd)?.cwd
            return (
              <div key={s.host}>
                <h3>Room workspace · {s.host}</h3>
                {path ? (
                  <div className="copy-path">
                    <code className="path">{path}</code>
                    <IconButton
                      label="Copy workspace path"
                      onClick={() =>
                        navigator.clipboard.writeText(path).then(() => toast('Copied workspace path'))
                      }
                    >
                      <Copy />
                    </IconButton>
                  </div>
                ) : (
                  <p className="hint">Opens on the first request.</p>
                )}
              </div>
            )
          })}
      <p className="hint">
        Each host runs its own CLIs. To connect another computer, run <code>npm start -- pair NAME</code>{' '}
        on the server and follow the linked host instructions in the README.
      </p>
    </div>
  )
}

function Receipts({ m }: { m: Message }) {
  const { room, inspect, open } = useRoom()
  return (
    <div className="stack">
      <p>
        #{m.id} · {displayName(m.from)} · <Clock at={m.at} />
      </p>
      <blockquote>{brief(m.body, 240)}</blockquote>
      <div className="receipts">
        {room.seats.map((s, i) => {
          const inbox = m.recipients.includes(s.handle)
          const { seen, acted } = delivered(room, s)
          const via = room.turns.find(
            (t) => t.handle === s.handle && t.status !== 'failed' && t.inbox.includes(m.id),
          )
          const status = s.dismissed?.includes(m.id)
            ? 'Dismissed'
            : m.from === s.handle
              ? 'Author'
              : !allowed(s, m)
                ? 'Not shared'
                : via?.status === 'stopped'
                  ? 'Interrupted'
                  : via?.status === 'active'
                    ? 'In progress'
                    : acted.has(m.id)
                      ? 'Turn complete'
                      : inbox
                        ? 'Queued'
                        : seen.has(m.id)
                          ? 'Received as context'
                          : s.seed.includes(m.id)
                            ? 'Shared on join'
                            : 'Retrievable'
          return (
            <button
              key={s.handle}
              onClick={() => {
                open(null)
                inspect(s.handle)
              }}
            >
              <Avatar name={s.handle} size={29} index={i} />
              {displayName(s.handle)}
              <small>{status}</small>
              <ChevronRight size={15} />
            </button>
          )
        })}
      </div>
      <p className="hint">
        Delivery means the message was supplied to a session. Only the model knows how much it used.
      </p>
    </div>
  )
}

function Compare({ m }: { m: Message }) {
  const { room, compose } = useRoom()
  const [skip, set] = useState<string[]>([])
  const replies = room.messages.filter((r) => r.replyTo === m.id && r.from !== 'you')
  const shared = replies.filter((r) => !skip.includes(r.from))
  return (
    <div className="stack">
      <p>{m.body}</p>
      <div className="compare">
        {m.recipients.map((name) => {
          const reply = replies.find((r) => r.from === name)
          const index = room.seats.findIndex((s) => s.handle === name)
          const active = !room.seats[index]?.benched
          return (
            <section key={name}>
              <label className="checkbox">
                <input
                  type="checkbox"
                  checked={!!reply && !skip.includes(name)}
                  disabled={!reply}
                  onChange={() =>
                    set(skip.includes(name) ? skip.filter((n) => n !== name) : [...skip, name])
                  }
                />
                <Avatar name={name} index={index} size={26} />
                <span>{displayName(name)}</span>
              </label>
              <div className="take">
                {reply ? <MessageBody text={reply.body} /> : <p>Awaiting a reply</p>}
              </div>
              {reply && !room.archived && active && (
                <button className="text-button" onClick={() => compose({ to: ['@' + name], reply })}>
                  <CornerDownRight size={15} />
                  Follow up with {displayName(name)}
                </button>
              )}
            </section>
          )
        })}
      </div>
      <p className="hint">
        Follow up privately in the same session, or draft a comparison with the checked answers. You can
        edit either message before sending.
      </p>
      {!room.archived && (
        <footer className="actions">
          <button
            className="primary"
            disabled={!shared.length}
            onClick={() =>
              compose({
                to: ['@all'],
                quote: [
                  'Compare these proposals. Where do they disagree, and what would you choose?',
                  ...shared.map((r) => displayName(r.from) + '\n' + r.body),
                ].join('\n\n'),
              })
            }
          >
            <GitCompareArrows />
            Draft comparison
          </button>
        </footer>
      )}
    </div>
  )
}

export function Modals({
  modal,
  subject,
  workspaceHost,
  close,
}: {
  modal: Exclude<Modal, null>
  subject?: Message
  workspaceHost?: string
  close: () => void
}) {
  const { room, act, live, notice } = useDesk()
  const [name, set] = useState(room?.name || '')
  const names: Record<Exclude<Modal, null>, string> = {
    create: 'New room',
    join: 'Add participant',
    guide: 'Dugout guide',
    hosts: 'Connected hosts',
    search: 'Search',
    rename: 'Rename room',
    changes: 'Workspace changes',
    archive: 'Archive room?',
    receipts: 'Delivery details',
    compare: 'Independent replies',
  }
  return (
    <Dialog title={names[modal]} onClose={close} wide={modal === 'compare' || modal === 'changes'}>
      {notice && (
        <p className="dialog-feedback" role="status">
          {notice}
        </p>
      )}
      {modal === 'changes' && <ChangeView initial={workspaceHost} />}
      {(modal === 'create' || modal === 'join') && <TeamForm joining={modal === 'join'} close={close} />}
      {modal === 'search' && <SearchBox />}
      {modal === 'hosts' && <Hosts />}
      {modal === 'guide' && <Guide />}
      {modal === 'receipts' && subject && <Receipts m={subject} />}
      {modal === 'compare' && subject && <Compare m={subject} />}
      {modal === 'rename' && (
        <form
          className="stack"
          onSubmit={async (e) => {
            e.preventDefault()
            if (await act({ type: 'rename', name })) close()
          }}
        >
          <label>
            Room name
            <input
              data-focus
              required
              maxLength={90}
              value={name}
              onChange={(e) => set(e.target.value)}
            />
          </label>
          <footer className="actions">
            <button className="primary" disabled={!name.trim()}>
              <Check />
              Save
            </button>
          </footer>
        </form>
      )}
      {modal === 'archive' && (
        <div className="stack">
          <p>
            {live.length
              ? 'Wait for active turns to finish or stop them first.'
              : 'Archiving pauses the room. Messages, sessions, queued requests and working files stay in place.'}
          </p>
          <footer className="actions">
            <button className="secondary" onClick={close}>
              Cancel
            </button>
            <button
              className="primary"
              disabled={!!live.length}
              onClick={async () => {
                if (await act({ type: 'archive', value: true })) close()
              }}
            >
              Archive room
            </button>
          </footer>
        </div>
      )}
    </Dialog>
  )
}
