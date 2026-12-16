import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { MessageBody } from './markdown.tsx'
import {
  ArrowDown,
  ArrowRight,
  Bookmark,
  Check,
  ChevronRight,
  Copy,
  CornerDownRight,
  Ellipsis,
  Eye,
  EyeOff,
  GitCompareArrows,
  Hourglass,
  ListChecks,
  LockKeyhole,
  MessageCircleQuestion,
  Pause,
  Play,
  Reply,
  Send,
  Square,
  TriangleAlert,
  UserPlus,
  Zap,
} from 'lucide-react'
import { displayName, type Message, type Permission } from '../src/shared.ts'
import { useRoom, type Compose } from './state.ts'
import { Avatar, ShuffleLab } from './art.tsx'
import { brief, Clock, IconButton } from './ui.tsx'
import { Composer } from './composer.tsx'

function Question({ m }: { m: Message }) {
  const { act, room, jump } = useRoom()
  const [custom, setCustom] = useState(false)
  const [body, setBody] = useState('')
  const [pending, busy] = useState(false)
  async function answer(text: string) {
    if (!text.trim() || pending) return
    busy(true)
    await act({ type: 'answer', id: m.id, body: text })
    busy(false)
  }
  if (m.answer)
    return (
      <button className="answered" onClick={() => jump(m.answer!)}>
        <Check />
        Answered <ChevronRight />
      </button>
    )
  if (room.archived) return null
  if (!custom && room.practice && m.id === 4)
    return (
      <div className="answers">
        {['Keep looping', 'Stop after one'].map((t) => (
          <button key={t} className="secondary" disabled={pending} onClick={() => answer(t)}>
            {t}
          </button>
        ))}
        <button className="text-button" onClick={() => setCustom(true)}>
          Other…
        </button>
      </div>
    )
  return (
    <form
      className="answer"
      onSubmit={(e) => {
        e.preventDefault()
        void answer(body)
      }}
    >
      <input
        placeholder={'Answer @' + m.from}
        aria-label="Your answer"
        value={body}
        onChange={(e) => setBody(e.target.value)}
        autoFocus={custom}
      />
      <IconButton label="Send answer" disabled={!body.trim() || pending} type="submit">
        <Send />
      </IconButton>
    </form>
  )
}

function Row({ m }: { m: Message }) {
  const { room: r, act, compose, inspect, open, jump, toast } = useRoom()
  const index = r.seats.findIndex((s) => s.handle === m.from)
  const mine = m.from === 'you'
  const [tools, showTools] = useState(false)
  const parent = m.replyTo ? r.messages[m.replyTo - 1] : undefined
  const attention = m.question && !m.answer
  function pin() {
    act({ type: 'pin', id: m.id, value: !m.pinned })
  }
  const dest = m.to.map((a) => (a === '@all' ? 'Everyone' : a === '@you' ? 'You' : a)).join(', ')
  return (
    <article
      className={`message ${attention ? 'attention' : ''} ${tools ? 'tools-open' : ''}`}
      id={'m' + m.id}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) showTools(false)
      }}
    >
      <div className="author">
        {mine ? (
          <Avatar name="you" />
        ) : (
          <button aria-label={'Inspect @' + m.from} onClick={() => inspect(m.from)}>
            <Avatar name={m.from} index={index} />
          </button>
        )}
      </div>
      <div className="msg-content">
        <div className="msg-meta">
          {mine ? (
            <strong>You</strong>
          ) : (
            <button className="name" onClick={() => inspect(m.from)}>
              {displayName(m.from)}
            </button>
          )}
          {dest && !m.question && (
            <button className="destination" title="Delivery details" onClick={() => open('receipts', m)}>
              <ArrowRight />
              {m.visibility === 'direct' && <LockKeyhole />}
              <span>{dest}</span>
            </button>
          )}
          {m.visibility === 'independent' && (
            <span className="label">
              <EyeOff />
              Independent
            </span>
          )}
          {m.delivery === 'interrupt' && (
            <span className="label urgent">
              <Zap />
              Interrupt
            </span>
          )}
          {attention && (
            <span className="label question">
              <MessageCircleQuestion />
              Needs you
            </span>
          )}
          <Clock at={m.at} />
          {m.pinned && (
            <button className="pinned" onClick={pin} title="Unpin" disabled={r.archived}>
              <Bookmark />
            </button>
          )}
          <IconButton
            className="touch-tools"
            label="Message actions"
            aria-expanded={tools}
            onClick={() => showTools(!tools)}
          >
            <Ellipsis />
          </IconButton>
        </div>
        {parent && parent.id < m.id - 1 && (
          <button onClick={() => jump(parent.id)} className="parent">
            <CornerDownRight />
            {displayName(parent.from)} · {brief(parent.body, 78)}
          </button>
        )}
        <MessageBody text={m.body} />
        {r.practice && m.id === 3 && m.from === 'moss' && m.body.includes('Try a few shuffles') && (
          <ShuffleLab />
        )}
        {m.question && <Question m={m} />}
        {m.visibility === 'independent' && (
          <button className="compare-link" onClick={() => open('compare', m)}>
            <GitCompareArrows />
            Compare replies · {r.messages.filter((v) => v.replyTo === m.id && v.from !== 'you').length}/
            {m.recipients.length}
          </button>
        )}
      </div>
      <div className="msg-actions" onClick={() => showTools(false)}>
        {!r.archived && (
          <IconButton label={m.pinned ? 'Unpin message' : 'Pin message'} onClick={pin}>
            <Bookmark fill={m.pinned ? 'currentColor' : 'none'} />
          </IconButton>
        )}
        <IconButton label="Delivery details" onClick={() => open('receipts', m)}>
          <Eye />
        </IconButton>
        <IconButton
          label="Copy message"
          onClick={() => navigator.clipboard.writeText(m.body).then(() => toast('Copied message'))}
        >
          <Copy />
        </IconButton>
        {!r.archived && (
          <IconButton
            label="Reply"
            onClick={() => compose({ to: mine ? m.to : ['@' + m.from], reply: m })}
          >
            <Reply />
          </IconButton>
        )}
      </div>
    </article>
  )
}

function Request({ p }: { p: Permission }) {
  const { act } = useRoom()
  return (
    <div className="request">
      <strong>
        <ListChecks />@{p.handle} · {p.title}
      </strong>
      <pre>{p.detail}</pre>
      <div className="actions">
        <button
          className="secondary"
          onClick={() => act({ type: 'permission', id: p.id, allow: false })}
        >
          Decline
        </button>
        <button className="primary" onClick={() => act({ type: 'permission', id: p.id, allow: true })}>
          Allow once
        </button>
      </div>
    </div>
  )
}

function Running() {
  const { room: r, act, live, permissions, inspect } = useRoom()
  return (
    <>
      {live.map((a) => (
        <div key={a.handle} className="turn">
          <button className="name" onClick={() => inspect(a.handle)}>
            <i className="dot working" />
            {displayName(a.handle)}
          </button>
          <span>{a.stopping ? 'Stopping…' : a.status}</span>
          <IconButton
            disabled={a.stopping}
            label={'Stop ' + a.handle}
            onClick={() => act({ type: 'stop', handle: a.handle })}
          >
            <Square />
          </IconButton>
          {a.preview && <div className="preview">{a.preview}</div>}
        </div>
      ))}
      {r.seats
        .filter((s) => s.error && !s.benched)
        .map((s) => (
          <div key={s.handle} className="request">
            <strong>
              <TriangleAlert />
              {displayName(s.handle)} paused
            </strong>
            <p>{s.error}</p>
            <div className="actions">
              <button className="secondary" onClick={() => inspect(s.handle)}>
                Inspect inbox
              </button>
              {!r.archived && (
                <button
                  className="secondary"
                  onClick={() => act({ type: 'seat', handle: s.handle, paused: false })}
                >
                  <Play />
                  Retry
                </button>
              )}
            </div>
          </div>
        ))}
      {permissions.map((p) => (
        <Request key={p.id} p={p} />
      ))}
    </>
  )
}

function day(at: number) {
  const d = new Date(at)
  if (d.toDateString() === new Date().toDateString()) return 'Today'
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })
}

export function Chat({ compose }: { compose?: Compose }) {
  const { room, open, live, permissions, jump } = useRoom()
  const ref = useRef<HTMLDivElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const bottom = useRef(true)
  const [away, setAway] = useState(false)
  const questions = room.messages.filter((m) => m.question && !m.answer)
  const waiting = questions[0]
  function scroll() {
    const el = ref.current
    if (el && bottom.current) el.scrollTop = el.scrollHeight
  }
  useLayoutEffect(scroll, [room.messages.length, live.length, permissions.length])
  useEffect(() => {
    const observer = new ResizeObserver(scroll)
    observer.observe(list.current!)
    observer.observe(ref.current!)
    return () => observer.disconnect()
  }, [])
  return (
    <>
      {room.paused && !room.archived && (
        <div className="pause-strip">
          <Pause />
          Paused · Running turns can finish. New requests wait.
        </div>
      )}
      <div
        className="scroller"
        ref={ref}
        onScroll={(e) => {
          const el = e.currentTarget
          bottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 64
          setAway(!bottom.current)
        }}
      >
        <div className="timeline" ref={list}>
          {room.messages.map((m, i) => (
            <div key={m.id}>
              {(!i || day(m.at) !== day(room.messages[i - 1].at)) && (
                <div className="day">{day(m.at)}</div>
              )}
              <Row m={m} />
            </div>
          ))}
          {!room.messages.length && (
            <div className="welcome">
              <div className="welcome-art">
                {room.seats.length ? (
                  room.seats.map((s, i) => <Avatar key={s.handle} name={s.handle} index={i} size={52} />)
                ) : (
                  <UserPlus />
                )}
              </div>
              <h2>{room.seats.length ? 'The room is yours.' : 'Pick your teammates'}</h2>
              <p>
                {!room.seats.length
                  ? 'Give each agent a handle, or start with a note for later.'
                  : room.practice
                    ? 'Try asking “What can you see?” or “Ask me a question.” Practice replies are scripted.'
                    : 'Start with the whole team, or address someone with @. The first request starts their provider session.'}
              </p>
              {!room.archived && (
                <button className="secondary" onClick={() => open('join')}>
                  <UserPlus />
                  Add participant
                </button>
              )}
            </div>
          )}
          <Running />
        </div>
      </div>
      <div className="floats">
        {away && (
          <button
            className="secondary"
            onClick={() => {
              bottom.current = true
              scroll()
            }}
          >
            <ArrowDown />
            Latest
          </button>
        )}
        {waiting && waiting.id < room.messages.length - 2 && (
          <button className="secondary" onClick={() => jump(waiting.id)}>
            <Hourglass />
            {questions.length} waiting for you
          </button>
        )}
      </div>
      {room.archived ? (
        <div className="archive-note">This room is archived. Restore it to continue.</div>
      ) : (
        <Composer request={compose} />
      )}
    </>
  )
}
