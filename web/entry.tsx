import { createRoot } from 'react-dom/client'
import { useEffect, useState } from 'react'
import '@fontsource-variable/dm-sans'
import '@fontsource/lobster/latin-400.css'
import './style.css'
import { Brand } from './art.tsx'
import { useServer } from './connection.ts'
import { Context, type Modal, type Compose } from './state.ts'
import type { Message } from '../src/shared.ts'
import { Rail, TopBar, Lineup } from './panels.tsx'
import { Chat } from './chat.tsx'
import { Modals } from './dialogs.tsx'
import { SquarePen, FlaskConical, X, TriangleAlert } from 'lucide-react'
import { IconButton } from './ui.tsx'

function App() {
  const { data, act, select, connected, locked, notice, toast, standalone } = useServer()
  const [dark, setDark] = useState(() => localStorage.getItem('dugout.theme') === 'dark')
  const [modal, setModal] = useState<Modal>(null)
  const [subject, setSubject] = useState<Message>()
  const [workspaceHost, setWorkspaceHost] = useState<string>()
  const [left, setLeft] = useState(false)
  const [right, setRight] = useState(false)
  const [collapsed, setCollapsed] = useState(false)
  const [seat, setSeat] = useState<string>()
  const [compose, setCompose] = useState<Compose & { roomId: string }>()
  // A compose action belongs to this room and is consumed once, even if the
  // editor is later remounted on archive, restore or a change of room.
  useEffect(() => {
    if (compose) setCompose(undefined)
  }, [compose])
  const room = data?.room
  const id = room?.id

  function open(name: Modal, m?: Message, host?: string) {
    setWorkspaceHost(host)
    setSubject(m)
    setModal(name)
    if (name) setLeft(false)
  }
  function inspect(handle?: string) {
    setSeat(handle)
    setRight(true)
    setCollapsed(false)
    setLeft(false)
  }
  function jump(n: number) {
    setModal(null)
    setRight(false)
    const row = document.getElementById('m' + n)
    row?.scrollIntoView({ block: 'center', behavior: 'smooth' })
    row?.animate([{ background: 'var(--highlight)' }, { background: 'transparent' }], { duration: 2200 })
  }

  useEffect(() => {
    document.documentElement.dataset.theme = dark ? 'dark' : 'light'
    localStorage.setItem('dugout.theme', dark ? 'dark' : 'light')
  }, [dark])
  useEffect(() => {
    setLeft(false)
    setRight(false)
    setSeat(undefined)
    setModal(null)
    setCompose(undefined)
  }, [id])
  useEffect(() => {
    document.title = room ? (data?.permissions.length ? '• ' : '') + room.name + ' · Dugout' : 'Dugout'
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !modal) {
        setLeft(false)
        setRight(false)
      }
      if (modal) return
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        open('search')
      }
      if (e.altKey && e.key.toLowerCase() === 'n') {
        e.preventDefault()
        open('create')
      }
      if (e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLInputElement) return
      if (e.key === '?') {
        e.preventDefault()
        open('guide')
      }
      if (e.key === '/' && !e.metaKey && !e.ctrlKey) {
        e.preventDefault()
        document.getElementById('compose')?.focus()
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [modal, room, data?.permissions.length])

  if (locked || !data)
    return (
      <main className="startup">
        <Brand />
        {locked ? (
          <>
            <h1>Open your private link</h1>
            <p>
              Use the full address printed by <code>npm start</code> in the terminal. Each server restart
              creates a new link.
            </p>
            <form
              onSubmit={(e) => {
                e.preventDefault()
                const text = String(new FormData(e.currentTarget).get('key')).trim()
                sessionStorage.setItem('dugout.control', text.split('#').at(-1)!)
                location.reload()
              }}
            >
              <input
                type="password"
                autoComplete="off"
                name="key"
                placeholder="Paste control link"
                required
              />
              <button className="primary">Connect</button>
            </form>
          </>
        ) : (
          <p>Connecting to your rooms…</p>
        )}
      </main>
    )

  return (
    <Context.Provider
      value={{
        ...data,
        act,
        connected,
        toast,
        notice,
        standalone,
        select: (room) => {
          select(room)
          setLeft(false)
          setModal(null)
        },
        open,
        inspect,
        jump,
        compose: (c) => {
          setRight(false)
          setModal(null)
          if (id) setCompose({ ...c, roomId: id })
        },
      }}
    >
      <div
        className={`desk ${left ? 'show-left' : ''} ${right ? 'show-right' : ''} ${collapsed ? 'collapsed' : ''}`}
      >
        <button
          aria-label="Close side panel"
          tabIndex={-1}
          className="shade"
          onClick={() => {
            setLeft(false)
            setRight(false)
          }}
        />
        <Rail dark={dark} toggle={() => setDark(!dark)} close={() => setLeft(false)} />
        {room ? (
          <main className="work">
            <TopBar
              left={() => {
                setLeft(true)
                setRight(false)
              }}
              right={() => {
                if (window.matchMedia('(max-width: 1100px)').matches) {
                  setRight(!right)
                  setLeft(false)
                } else setCollapsed(!collapsed)
              }}
            />
            {!connected && (
              <div className="warning" role="status">
                <TriangleAlert />
                Connection lost. Retrying…
              </div>
            )}
            <Chat key={room.id} compose={compose?.roomId === room.id ? compose : undefined} />
          </main>
        ) : (
          <main className="empty">
            <Brand />
            <h1>What are we working on?</h1>
            <p>Start with a project and a few agents, or play through a practice handoff.</p>
            <div className="actions">
              <button className="secondary" onClick={() => act({ type: 'example' })}>
                <FlaskConical />
                Try the example
              </button>
              <button className="primary" onClick={() => open('create')}>
                <SquarePen />
                New room
              </button>
            </div>
          </main>
        )}
        {room && (
          <Lineup
            key={room.id}
            seat={seat}
            back={() => setSeat(undefined)}
            close={() => setRight(false)}
          />
        )}
        {modal && (
          <Modals
            modal={modal}
            subject={subject}
            workspaceHost={workspaceHost}
            close={() => setModal(null)}
          />
        )}
        {notice && !modal && (
          <div className="toast" role="alert">
            {notice}
            <IconButton label="Dismiss" onClick={() => toast('')}>
              <X />
            </IconButton>
          </div>
        )}
      </div>
    </Context.Provider>
  )
}

createRoot(document.getElementById('root')!).render(<App />)
