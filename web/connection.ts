import { useEffect, useRef, useState } from 'react'
import type { Snapshot } from '../src/shared.ts'
import type { Action } from '../src/schema.ts'
import type { Reply } from './state.ts'

const incoming = location.hash.slice(1)
const authKey = 'dugout.control'
if (incoming) {
  sessionStorage.setItem(authKey, incoming)
  history.replaceState(null, '', location.pathname + location.search)
}
// Pasting the next startup link into an already open tab can be a same-document
// navigation. Reboot the connection with the new fragment in that case too.
window.addEventListener('hashchange', () => {
  if (location.hash.length > 1) location.reload()
})
const token = sessionStorage.getItem(authKey)
const auth = { Authorization: 'Bearer ' + token }
const current = () => new URLSearchParams(location.search).get('room') ?? ''

export function useServer() {
  const [data, setData] = useState<Snapshot | null>(null)
  const [connected, setConnected] = useState(false)
  const [locked, setLocked] = useState(!token)
  const [notice, toast] = useState('')
  const id = useRef(current())
  const latest = useRef(0)
  const stale = useRef(true)
  const timeout = useRef<number>(undefined)
  useEffect(() => {
    clearTimeout(timeout.current)
    if (notice) timeout.current = window.setTimeout(() => toast(''), 5500)
  }, [notice])

  async function refresh() {
    const seq = ++latest.current
    try {
      const res = await fetch('/api/snapshot?room=' + encodeURIComponent(id.current), { headers: auth })
      if (res.status === 401) {
        setLocked(true)
        return
      }
      if (!res.ok) throw new Error('Reconnect')
      const next: Snapshot = await res.json()
      if (seq !== latest.current) return
      id.current = next.room?.id || ''
      setData(next)
      stale.current = false
      setConnected(true)
    } catch {
      if (seq === latest.current) {
        stale.current = true
        setConnected(false)
      }
    }
  }

  function select(room: string) {
    id.current = room
    const url = new URL(location.href)
    if (room) url.searchParams.set('room', room)
    else url.searchParams.delete('room')
    history.pushState(null, '', url)
    void refresh()
  }
  useEffect(() => {
    if (locked) return
    const controller = new AbortController()
    async function watch() {
      while (!controller.signal.aborted) {
        try {
          const res = await fetch('/api/watch', { headers: auth, signal: controller.signal })
          if (res.status === 401) {
            setLocked(true)
            return
          }
          if (!res.ok || !res.body) throw new Error()
          const reader = res.body.pipeThrough(new TextDecoderStream()).getReader()
          let buffer = ''
          while (true) {
            const { done, value } = await reader.read()
            if (done) break
            const lines = (buffer + value).split('\n')
            buffer = lines.pop()!
            if (stale.current || lines.includes('change')) {
              await refresh()
              continue
            }
            for (const line of lines) {
              if (line === 'heartbeat' || !line) continue
              const change = JSON.parse(line) as { id: string; live: Snapshot['live'] }
              setData((prev) => (prev?.room?.id === change.id ? { ...prev, live: change.live } : prev))
            }
          }
        } catch {
          /* reconnect after transient disconnect */
        }
        if (controller.signal.aborted) return
        setConnected(false)
        await new Promise((resolve) => setTimeout(resolve, 1500))
      }
    }
    void watch()
    const back = () => {
      id.current = current()
      void refresh()
    }
    window.addEventListener('popstate', back)
    window.addEventListener('focus', refresh)
    return () => {
      controller.abort()
      window.removeEventListener('popstate', back)
      window.removeEventListener('focus', refresh)
    }
  }, [locked])

  async function act(command: Action): Promise<Reply | null> {
    const target = data?.room?.id ?? ''
    try {
      const res = await fetch('/api/action?room=' + target, {
        method: 'POST',
        headers: { ...auth, 'Content-Type': 'application/json' },
        body: JSON.stringify(command),
      })
      if (res.status === 401) setLocked(true)
      const result = await res.json()
      if (!res.ok) throw new Error(result.error || 'Action failed.')
      if (command.type === 'create' || command.type === 'example') select(result.id)
      else await refresh()
      return result
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Connection lost.')
      return null
    }
  }
  return { data, connected, locked, notice, toast, select, act, standalone: false }
}
