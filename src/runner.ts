import type { Changes, Host, ModelChoice, Provider, Workspace } from './shared.ts'
import type { Tool } from './schema.ts'

/** No database, login material, or other participants' sessions cross the host boundary. */
export type Job = {
  room: string
  handle: string
  workspace: Workspace
  provider: Provider
  model: string
  session?: string
  prompt: string
  independent: boolean
}
export type Callbacks = {
  signal: AbortSignal
  ready: (session: string, cwd: string) => void
  activity: (description: string) => void
  preview: (text: string) => void
  permission: (title: string, detail: string) => Promise<boolean>
  tool: (request: Tool) => Promise<unknown>
}
export type Runner = {
  info: Host
  run: (job: Job, callbacks: Callbacks) => Promise<string>
  models?: (provider: Exclude<Provider, 'demo'>) => Promise<ModelChoice[]>
  inspect?: (room: string, workspace: Workspace) => Promise<Changes>
  close?: () => void
}
