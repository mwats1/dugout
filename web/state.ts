import { createContext, useContext } from 'react'
import type { Changes, Message, ModelChoice, Project, Snapshot, Room } from '../src/shared.ts'
import type { Action } from '../src/schema.ts'

export type Modal =
  | 'create'
  | 'join'
  | 'guide'
  | 'hosts'
  | 'search'
  | 'rename'
  | 'archive'
  | 'receipts'
  | 'compare'
  | 'changes'
  | null
export type Compose = { to: string[]; reply?: Message; quote?: string }
export type Reply = { id: string; project?: Project; changes?: Changes; models?: ModelChoice[] }

export type Desk = Snapshot & {
  act: (command: Action) => Promise<Reply | null>
  open: (name: Modal, message?: Message, host?: string) => void
  select: (id: string) => void
  inspect: (handle?: string) => void
  compose: (c: Compose) => void
  jump: (id: number) => void
  toast: (text: string) => void
  notice: string
  standalone: boolean
  connected: boolean
}
export const Context = createContext<Desk | null>(null)
export const useDesk = () => useContext(Context)!
export function useRoom() {
  return useDesk() as Desk & { room: Room }
}
