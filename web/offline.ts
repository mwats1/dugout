/**
 * This replaces connection.ts only in the one-file playground. No network client,
 * database or host executables are linked into this build.
 */
import { useEffect, useRef, useState } from 'react'
import { Projection } from '../src/projection.ts'
import { Engine } from '../src/engine.ts'
import { example, practice } from '../src/practice.ts'
import { action, type Action } from '../src/schema.ts'
import type { Room } from '../src/shared.ts'
import type { Reply } from './state.ts'

const storage = 'dugout.practice.v1'
const ledger = new Projection()
let initial = ''
try {
  const saved = JSON.parse(sessionStorage.getItem(storage) || 'null') as {
    rooms: Room[]
    id: string
  } | null
  for (const room of saved?.rooms || []) if (room.practice) ledger.rooms.set(room.id, room)
  initial = saved?.id || ''
  ledger.recover()
} catch {
  ledger.rooms.clear()
}
if (!ledger.rooms.size) {
  const room = example()
  ledger.commit(room.id, { kind: 'create', room })
}
const engine = new Engine(ledger)
engine.register(practice)

export function useServer() {
  const id = useRef(initial)
  const [data, setData] = useState(() => structuredClone(engine.snapshot(id.current)))
  const [notice, toast] = useState('')
  function refresh() {
    const state = engine.snapshot(id.current)
    setData(structuredClone(state))
    try {
      sessionStorage.setItem(
        storage,
        JSON.stringify({ id: id.current, rooms: [...ledger.rooms.values()] }),
      )
    } catch {
      /* storage optional */
    }
  }
  function select(room: string) {
    id.current = room
    refresh()
  }
  useEffect(() => {
    engine.changed = refresh
    refresh()
    return () => {
      engine.changed = () => {}
    }
  }, [])
  useEffect(() => {
    const timer = setTimeout(() => toast(''), 4500)
    return () => clearTimeout(timer)
  }, [notice])
  async function act(input: Action): Promise<Reply | null> {
    try {
      const cmd = action.parse(input)
      if (cmd.type === 'example') {
        const room = example()
        ledger.commit(room.id, { kind: 'create', room })
        select(room.id)
        return { id: room.id }
      }
      if (cmd.type === 'create' && !cmd.practice)
        throw new Error('This file supports practice rooms only.')
      const room = engine.execute(data.room?.id || '', cmd)
      if (cmd.type === 'create') select(room)
      return { id: room }
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Action failed.')
      return null
    }
  }
  return { data, connected: true, locked: false, act, select, toast, notice, standalone: true }
}
