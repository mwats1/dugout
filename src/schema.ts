import { z } from 'zod'
import { providers } from './shared.ts'

const id = z.number().int().positive()
const title = z.string().trim().min(1).max(90)
export const handle = z
  .string()
  .regex(/^[a-z0-9][a-z0-9-]{0,30}$/, 'Use lowercase letters, numbers and hyphens')
const duties = z
  .array(handle)
  .max(8)
  .transform((tags) => [...new Set(tags)])
const context = z.enum(['room', 'addressed', 'pins'])
export const folder = z.string().trim().min(1).max(2048)
export const hostInfo = z.object({
  name: handle,
  providers: z.array(z.enum(providers)),
  projects: z
    .array(z.object({ path: folder, git: z.boolean(), branch: z.string().optional() }))
    .max(100),
})
export const workspaceSchema = z.object({ path: folder, mode: z.enum(['worktree', 'folder']) })
export const liveProvider = z.enum(['codex', 'claude', 'agy'])
export const modelId = z
  .string()
  .trim()
  .max(120)
  .regex(/^[a-zA-Z0-9_./: +()-]*$/)
export const modelChoice = z.object({ id: modelId.min(1), label: z.string().trim().min(1).max(150) })
export const seatInput = z.object({
  handle,
  host: handle,
  workspace: workspaceSchema,
  provider: z.enum(providers),
  model: modelId.default(''),
  duties: duties.default([]),
  context: context.default('addressed'),
  seed: z.union([z.enum(['none', 'pins', 'all']), z.array(id)]).default('none'),
  paused: z.boolean().default(false),
})
export type SeatInput = z.input<typeof seatInput>

export const messageShape = {
  body: z.string().trim().min(1).max(32000).describe('Markdown message'),
  to: z
    .array(z.string().min(1).max(36))
    .max(32)
    .describe('Who should take a turn, e.g. ["@nova"] or ["#review"]. [] posts a quiet note.'),
  visibility: z.enum(['room', 'direct']).default('room'),
  delivery: z.enum(['queue', 'interrupt']).default('queue'),
  replyTo: id.optional(),
}
export const historyShape = {
  before: id.optional().describe('Return messages older than this message ID'),
  query: z.string().max(120).optional(),
  pinned: z.boolean().default(false),
  limit: z.number().int().min(1).max(40).default(12),
}
export const askShape = { question: z.string().trim().min(1).max(4000) }
export const roomTool = z.discriminatedUnion('name', [
  z.object({ name: z.literal('room_post'), input: z.object(messageShape) }),
  z.object({ name: z.literal('room_history'), input: z.object(historyShape) }),
  z.object({ name: z.literal('room_ask_human'), input: z.object(askShape) }),
  z.object({ name: z.literal('room_roster'), input: z.object({}) }),
])
export type Tool = z.output<typeof roomTool>

export const action = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('create'),
    name: title,
    practice: z.boolean().default(false),
    seats: z.array(seatInput).max(16).default([]),
  }),
  z.object({ type: z.literal('example') }),
  z.object({ type: z.literal('project'), path: folder }),
  z.object({ type: z.literal('models'), host: handle, provider: liveProvider }),
  z.object({ type: z.literal('inspect'), host: handle }),
  z.object({ type: z.literal('rename'), name: title }),
  z.object({ type: z.literal('archive'), value: z.boolean() }),
  z.object({ type: z.literal('pause'), value: z.boolean() }),
  z.object({ type: z.literal('step'), handle: handle.optional() }),
  z.object({ type: z.literal('join'), seat: seatInput }),
  z.object({
    type: z.literal('seat'),
    handle,
    duties: duties.optional(),
    context: context.optional(),
    paused: z.boolean().optional(),
  }),
  z.object({ type: z.literal('bench'), handle, value: z.boolean() }),
  z.object({ type: z.literal('dismiss'), handle, id, value: z.boolean() }),
  z.object({ type: z.literal('stop'), handle }),
  z.object({
    type: z.literal('post'),
    ...messageShape,
    visibility: z.enum(['room', 'direct', 'independent']).default('room'),
  }),
  z.object({ type: z.literal('pin'), id, value: z.boolean() }),
  z.object({ type: z.literal('answer'), id, body: messageShape.body }),
  z.object({ type: z.literal('permission'), id: z.string(), allow: z.boolean() }),
])
export type Action = z.input<typeof action>
export type Command = z.output<typeof action>
