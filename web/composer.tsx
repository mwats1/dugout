import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react'
import {
  ArrowUp,
  Check,
  CornerDownRight,
  EyeOff,
  Hash,
  ListEnd,
  LockKeyhole,
  MessageSquare,
  MinusCircle,
  User,
  Users,
  X,
  Zap,
} from 'lucide-react'
import { addresses, displayName, lineup, type Post } from '../src/shared.ts'
import { useRoom, type Compose } from './state.ts'
import { completing, leadingAddresses } from './address.ts'
import { brief, IconButton, Option, Pop } from './ui.tsx'

type Draft = Pick<Post, 'to' | 'body' | 'visibility' | 'delivery'> & {
  reply?: number
  manual?: boolean
  saved?: Draft
}
const blank = (hasSeats: boolean): Draft => ({
  to: hasSeats ? ['@all'] : [],
  body: '',
  visibility: 'room',
  delivery: 'queue',
})

export function Composer({ request }: { request?: Compose }) {
  const { room, act, toast, open, connected } = useRoom()
  const participants = lineup(room)
  const key = 'draft-' + room.id
  const editor = useRef<HTMLTextAreaElement>(null)
  const [draft, set] = useState<Draft>(
    () => JSON.parse(sessionStorage.getItem(key) || 'null') || blank(!!participants.length),
  )
  const { body, to, visibility, delivery } = draft
  const [sending, busy] = useState(false)
  const [cursor, setCursor] = useState<number>()
  const [highlight, setHighlight] = useState(0)
  const reply = draft.reply ? room.messages[draft.reply - 1] : undefined
  const options = addresses(room)
  const update = (patch: Partial<Draft>) => set((d) => ({ ...d, ...patch }))
  const mention = draft.manual ? undefined : completing(body, cursor)
  const choices =
    mention && !options.includes(mention.toLowerCase())
      ? options.filter((a) => a.startsWith(mention.toLowerCase()))
      : []
  const typed = draft.manual ? [] : leadingAddresses(body)
  const targets = typed.length ? typed : to
  const label = !targets.length
    ? 'Note'
    : targets.includes('@all')
      ? 'Everyone'
      : targets.length === 1
        ? targets[0]
        : targets.length + ' recipients'
  const people = participants.filter(
    (s) =>
      targets.includes('@all') ||
      targets.includes('@' + s.handle) ||
      s.duties.some((d) => targets.includes('#' + d)),
  )

  useEffect(() => {
    if (request) {
      set((d) => ({
        manual: true,
        to: request.to,
        reply: request.reply?.id,
        delivery: 'queue',
        visibility: request.reply?.visibility === 'direct' ? 'direct' : 'room',
        body: request.quote || '',
        // Keep the complete old draft, including its recipients and visibility.
        // Never splice unsent text into a new handoff or comparison.
        saved: d.body.trim() ? d : d.saved,
      }))
      setCursor(undefined)
      editor.current?.focus()
    }
  }, [request])
  useEffect(() => {
    sessionStorage.setItem(key, JSON.stringify(draft))
  }, [draft, key])
  const previous = useRef(participants.length)
  useEffect(() => {
    if (!previous.current && participants.length && !body) update({ to: ['@all'] })
    previous.current = participants.length
  }, [participants.length])
  useLayoutEffect(() => {
    const el = editor.current
    if (el) {
      el.style.height = 'auto'
      el.style.height = Math.min(el.scrollHeight, 180) + 'px'
    }
  }, [body])
  useEffect(() => setHighlight(0), [mention])

  function choose(address: string) {
    if (!editor.current || !mention || cursor === undefined) return
    const start = cursor - mention.length
    const pos = start + address.length + 1
    update({ body: body.slice(0, start) + address + ' ' + body.slice(cursor) })
    setCursor(undefined)
    requestAnimationFrame(() => {
      editor.current?.focus()
      editor.current?.setSelectionRange(pos, pos)
    })
  }
  async function submit() {
    if (sending || !connected || !body.trim()) return
    if (!participants.length && to.length) return open('join')
    if (visibility === 'independent' && people.length < 2)
      return toast('Choose at least two people for independent replies.')
    if (body.length > 32000) return toast('Shorten this message to 32,000 characters before sending.')
    const unknown = typed.find((t) => !options.includes(t))
    if (unknown) return toast('Nobody matches ' + unknown + '. Check the lineup.')
    busy(true)
    const sent = await act({ type: 'post', body, to: targets, visibility, delivery, replyTo: reply?.id })
    if (sent) {
      set(draft.saved ?? blank(!!participants.length))
      setCursor(undefined)
    }
    busy(false)
    requestAnimationFrame(() => editor.current?.focus())
  }
  function keyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.nativeEvent.isComposing) return
    if (choices.length) {
      if (e.key === 'Escape') {
        e.preventDefault()
        setCursor(undefined)
        return
      }
      if (['ArrowUp', 'ArrowDown'].includes(e.key)) {
        e.preventDefault()
        setHighlight((highlight + (e.key === 'ArrowUp' ? -1 : 1) + choices.length) % choices.length)
        return
      }
      if (e.key === 'Tab' || (e.key === 'Enter' && !e.shiftKey)) {
        e.preventDefault()
        choose(choices[highlight] || choices[0])
        return
      }
    }
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      void submit()
    }
  }
  function toggle(a: string, close: () => void) {
    if (a === '@all' || a === '') {
      update({ manual: true, to: a ? [a] : [], ...(!a && { visibility: 'room', delivery: 'queue' }) })
      return close()
    }
    const next = targets.includes(a)
      ? targets.filter((t) => t !== a)
      : [...targets.filter((t) => t !== '@all'), a]
    update({ manual: true, to: next.length ? next : ['@all'] })
  }
  return (
    <div className="composer-wrap">
      <div className="composer">
        {!!choices.length && (
          <div className="menu suggest">
            {choices.map((a, i) => (
              <button
                key={a}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => choose(a)}
                className={'option ' + (i === highlight ? 'selected' : '')}
              >
                {a[0] === '#' ? <Hash /> : <User />}
                {a}
              </button>
            ))}
          </div>
        )}
        {draft.saved && (
          <div className="quote saved-draft">
            <span>Previous draft saved</span>
            <button
              onClick={() => {
                set(draft.saved!)
                setCursor(undefined)
                editor.current?.focus()
              }}
            >
              Discard &amp; restore
            </button>
          </div>
        )}
        {reply && (
          <div className="quote">
            <CornerDownRight />
            {displayName(reply.from)}
            <span>{brief(reply.body)}</span>
            <IconButton label="Cancel reply" onClick={() => update({ reply: undefined })}>
              <X />
            </IconButton>
          </div>
        )}
        {!!typed.length && <div className="route-hint">Routing by mention to {targets.join(', ')}</div>}
        <textarea
          id="compose"
          aria-label="Write a message"
          placeholder={
            participants.length
              ? draft.manual
                ? 'Write a message…'
                : 'Message the room, @mention or #duty…'
              : 'Write a quiet note…'
          }
          rows={1}
          value={body}
          disabled={sending}
          maxLength={32000}
          onChange={(e) => {
            update({ body: e.target.value })
            setCursor(e.target.selectionStart)
          }}
          onClick={() => setCursor(undefined)}
          onKeyDown={keyDown}
        />
        <div className="toolbar">
          <Pop
            label={'Recipients · ' + label}
            trigger={
              <>
                {targets.length ? <Users /> : <MinusCircle />}
                <span>{label}</span>
              </>
            }
            up
            className="choice recipients"
          >
            {(close) => (
              <>
                {draft.manual && participants.length > 0 && (
                  <Option
                    title="Follow leading mentions"
                    detail="Use @all when none are given"
                    onClick={() => {
                      update({ manual: false, to: ['@all'] })
                      close()
                    }}
                  />
                )}
                {participants.length > 0 &&
                  options.map((a) => (
                    <Option
                      key={a}
                      title={a === '@all' ? 'Everyone' : a}
                      icon={a === '@all' ? <Users /> : a.startsWith('#') ? <Hash /> : <User />}
                      onClick={() => toggle(a, close)}
                      selected={targets.includes(a)}
                    />
                  ))}
                <Option
                  title="Quiet note"
                  detail="Save without waking anyone"
                  icon={<MinusCircle />}
                  selected={!targets.length}
                  onClick={() => toggle('', close)}
                />
                <button className="menu-done" onClick={close}>
                  Done <Check />
                </button>
              </>
            )}
          </Pop>
          <Pop
            label={'Visibility · ' + visibility}
            trigger={
              <>
                {visibility === 'room' ? (
                  <MessageSquare />
                ) : visibility === 'direct' ? (
                  <LockKeyhole />
                ) : (
                  <EyeOff />
                )}
                <span>
                  {visibility === 'room' ? 'Room' : visibility === 'direct' ? 'Direct' : 'Independent'}
                </span>
              </>
            }
            up
            disabled={!targets.length}
          >
            {(close) => (
              <>
                <Option
                  title="Room"
                  icon={<MessageSquare />}
                  detail="Visible to everyone. Only recipients take a turn."
                  selected={visibility === 'room'}
                  onClick={() => {
                    update({ visibility: 'room' })
                    close()
                  }}
                />
                <Option
                  title="Direct"
                  icon={<LockKeyhole />}
                  detail="Just you and the recipients. Replies come back to you."
                  selected={visibility === 'direct'}
                  onClick={() => {
                    update({ visibility: 'direct' })
                    close()
                  }}
                />
                <Option
                  title="Independent replies"
                  icon={<EyeOff />}
                  detail="Ask 2+ peers for separate takes. Only you see all answers."
                  selected={visibility === 'independent'}
                  disabled={people.length < 2}
                  onClick={() => {
                    update({ visibility: 'independent' })
                    close()
                  }}
                />
              </>
            )}
          </Pop>
          <Pop
            label={'Delivery · ' + delivery}
            trigger={
              <>
                {delivery === 'interrupt' ? <Zap /> : <ListEnd />}
                <span>{delivery === 'queue' ? 'Queue' : 'Interrupt'}</span>
              </>
            }
            up
            disabled={!targets.length}
            className={delivery === 'interrupt' ? 'choice urgent' : 'choice'}
            align="right"
          >
            {(close) => (
              <>
                <Option
                  title="Queue"
                  detail="Wait for running turns to finish"
                  icon={<ListEnd />}
                  selected={delivery === 'queue'}
                  onClick={() => {
                    update({ delivery: 'queue' })
                    close()
                  }}
                />
                <Option
                  title="Interrupt"
                  detail="Stop current turns. File changes stay."
                  icon={<Zap />}
                  selected={delivery === 'interrupt'}
                  onClick={() => {
                    update({ delivery: 'interrupt' })
                    close()
                  }}
                />
              </>
            )}
          </Pop>
          <button
            type="button"
            className="send"
            disabled={sending || !body.trim() || !connected}
            onClick={submit}
            title="Send · Enter"
            aria-label="Send message"
          >
            <ArrowUp />
          </button>
        </div>
      </div>
      <div className="composer-foot">
        {room.paused
          ? 'Paused · Messages will wait in inboxes'
          : visibility === 'independent'
            ? 'Independent · Room messaging off for this turn. Files stay shared.'
            : !targets.length
              ? 'Quiet note · No turns will start'
              : people.length === 1
                ? 'Wakes @' + people[0].handle
                : 'Wakes ' + people.length + ' participants'}
        <span>Shift + Enter for a new line</span>
      </div>
    </div>
  )
}
