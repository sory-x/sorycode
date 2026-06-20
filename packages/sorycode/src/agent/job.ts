import { Config } from "@/config/config"
import { InstanceRef, WorkspaceRef } from "@/effect/instance-ref"
import { RuntimeFlags } from "@/effect/runtime-flags"
import { attachWith } from "@/effect/run-service"
import { InstanceState } from "@/effect/instance-state"
import { Identifier } from "@/id/id"
import { Session } from "@/session/session"
import { MessageV2 } from "@/session/message-v2"
import { MessageID, SessionID } from "@/session/schema"
import type { SessionPrompt } from "@/session/prompt"
import { deriveSubagentSessionPermission } from "./subagent-permissions"
import { Agent } from "./agent"
import { normalizeDelegation } from "./delegation"
import { Cause, Clock, Context, Effect, Layer, Scope, SynchronizedRef } from "effect"

export type ItemStatus = "queued" | "running" | "completed" | "error"
export type JobStatus = "running" | "completed" | "error"
const DEFAULT_AGENT_JOB_ITEM_TIMEOUT_MS = 20 * 60 * 1000

export type Item = {
  index: number
  status: ItemStatus
  item: unknown
  prompt?: string
  session_id?: SessionID
  output?: string
  error?: string
  started_at?: number
  last_activity_at?: number
  completed_at?: number
}

export type Info = {
  id: string
  status: JobStatus
  subagent_type: string
  max_concurrency: number
  parent_session_id: SessionID
  created_at: number
  updated_at: number
  completed_at?: number
  total: number
  running: number
  completed: number
  error: number
  items: Item[]
}

export type PromptOps = {
  resolvePromptParts(template: string): Effect.Effect<SessionPrompt.PromptInput["parts"]>
  prompt(input: SessionPrompt.PromptInput): Effect.Effect<MessageV2.WithParts, unknown>
}

export type StartInput = {
  items: readonly unknown[]
  prompt_template: string
  max_concurrency: number
  subagent_type: string
  subagent_prompt?: string
  subagent_description?: string
  base_subagent_type?: string
  parent_session_id: SessionID
  parent_agent: string
  model: SessionPrompt.PromptInput["model"]
  ops: PromptOps
}

type State = {
  jobs: SynchronizedRef.SynchronizedRef<Map<string, Info>>
  scope: Scope.Scope
}

export interface Interface {
  readonly list: () => Effect.Effect<Info[]>
  readonly get: (id: string) => Effect.Effect<Info | undefined>
  readonly start: (input: StartInput) => Effect.Effect<Info>
}

export class Service extends Context.Service<Service, Interface>()("@sorycode/AgentJob") {}

function errorText(error: unknown) {
  if (error instanceof Error) return error.message
  return String(error)
}

function snapshot(job: Info): Info {
  return {
    ...job,
    items: job.items.map((item) => ({ ...item })),
  }
}

function count(items: Item[]) {
  return {
    running: items.filter((item) => item.status === "running").length,
    completed: items.filter((item) => item.status === "completed").length,
    error: items.filter((item) => item.status === "error").length,
  }
}

function lookup(item: unknown, path: string) {
  return path.split(".").reduce<unknown>((current, segment) => {
    if (typeof current !== "object" || current === null) return undefined
    return Reflect.get(current, segment)
  }, item)
}

function stringify(value: unknown) {
  if (typeof value === "string") return value
  if (value === undefined) return ""
  return JSON.stringify(value, null, 2)
}

function render(template: string, input: { item: unknown; index: number; total: number }) {
  return template.replace(/\{\{\s*(item(?:\.[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+)*)?|index|total)\s*\}\}/g, (_, key) => {
    if (key === "item") return stringify(input.item)
    if (key === "index") return String(input.index + 1)
    if (key === "total") return String(input.total)
    return stringify(lookup(input.item, key.slice("item.".length)))
  })
}

const resolveSubagent = Effect.fn("AgentJob.resolveSubagent")(function* (input: {
  agents: Agent.Interface
  subagentType: string
  prompt?: string
  description?: string
  baseSubagentType?: string
}) {
  const existing = yield* input.agents.get(input.subagentType)
  if (existing && !input.prompt) return existing
  if (existing?.native) {
    return yield* Effect.fail(
      new Error(`Refusing to overwrite native agent "${input.subagentType}". Use a unique subagent_type.`),
    )
  }
  if (existing && existing.prompt !== input.prompt) {
    return yield* Effect.fail(
      new Error(`Refusing to overwrite existing dynamic agent "${input.subagentType}". Use a unique subagent_type.`),
    )
  }
  if (existing) return existing
  if (!input.prompt) return

  const base = yield* input.agents.get(input.baseSubagentType ?? "general")
  if (!base) return yield* Effect.fail(new Error(`Base subagent not found: ${input.baseSubagentType ?? "general"}`))

  return yield* input.agents.registerDynamic({
    ...base,
    name: input.subagentType,
    description: input.description ?? `Temporary batch subagent: ${input.subagentType}`,
    prompt: input.prompt,
    mode: "subagent",
    native: false,
    hidden: true,
  })
})

export const layer = Layer.effect(
  Service,
  Effect.gen(function* () {
    const agents = yield* Agent.Service
    const config = yield* Config.Service
    const flags = yield* RuntimeFlags.Service
    const sessions = yield* Session.Service
    const state = yield* InstanceState.make<State>(
      Effect.fn("AgentJob.state")(function* () {
        return {
          jobs: yield* SynchronizedRef.make(new Map()),
          scope: yield* Scope.Scope,
        }
      }),
    )

    const update = Effect.fn("AgentJob.update")(function* (id: string, f: (job: Info) => Info) {
      return yield* SynchronizedRef.modify(
        (yield* InstanceState.get(state)).jobs,
        (jobs): readonly [Info | undefined, Map<string, Info>] => {
          const current = jobs.get(id)
          if (!current) return [undefined, jobs]
          const next = f(current)
          return [snapshot(next), new Map(jobs).set(id, next)]
        },
      )
    })

    const updateItem = Effect.fn("AgentJob.updateItem")(function* (
      id: string,
      index: number,
      f: (item: Item, now: number) => Item,
    ) {
      const now = yield* Clock.currentTimeMillis
      return yield* update(id, (job) => {
        const items = job.items.map((item) => (item.index === index ? f(item, now) : item))
        return {
          ...job,
          ...count(items),
          updated_at: now,
          items,
        }
      })
    })

    const finish = Effect.fn("AgentJob.finish")(function* (id: string) {
      const now = yield* Clock.currentTimeMillis
      return yield* update(id, (job) => ({
        ...job,
        status: job.items.some((item) => item.status === "error") ? "error" : "completed",
        ...count(job.items),
        updated_at: now,
        completed_at: now,
      }))
    })

    const list: Interface["list"] = Effect.fn("AgentJob.list")(function* () {
      return Array.from((yield* SynchronizedRef.get((yield* InstanceState.get(state)).jobs)).values())
        .map(snapshot)
        .toSorted((a, b) => a.created_at - b.created_at)
    })

    const get: Interface["get"] = Effect.fn("AgentJob.get")(function* (id) {
      const job = (yield* SynchronizedRef.get((yield* InstanceState.get(state)).jobs)).get(id)
      if (!job) return
      return snapshot(job)
    })

    const runItem = Effect.fn("AgentJob.runItem")(function* (id: string, input: StartInput, item: Item) {
      const next = yield* resolveSubagent({
        agents,
        subagentType: input.subagent_type,
        prompt: input.subagent_prompt,
        description: input.subagent_description,
        baseSubagentType: input.base_subagent_type,
      }).pipe(Effect.catchCause((cause) => Effect.die(Cause.squash(cause))))
      if (!next) return yield* Effect.fail(new Error(`Unknown agent type: ${input.subagent_type}`))
      const cfg = yield* config.get()
      const parent = yield* sessions.get(input.parent_session_id)
      const parentAgent = yield* agents.get(input.parent_agent).pipe(Effect.catchCause(() => Effect.succeed(undefined)))
      const prompt = render(input.prompt_template, {
        item: item.item,
        index: item.index,
        total: input.items.length,
      })
      yield* updateItem(id, item.index, (current, now) => ({
        ...current,
        status: "running",
        prompt,
        started_at: now,
        last_activity_at: now,
      }))
      const child = yield* sessions.create({
        parentID: input.parent_session_id,
        title: `Agent job item ${item.index + 1} (@${next.name} subagent)`,
        agent: next.name,
        permission: [
          ...deriveSubagentSessionPermission({
            parentSessionPermission: parent.permission ?? [],
            parentAgent,
            subagent: next,
          }),
          ...(cfg.experimental?.primary_tools?.map((tool) => ({
            pattern: "*",
            action: "allow" as const,
            permission: tool,
          })) ?? []),
        ],
      })
      yield* updateItem(id, item.index, (current) => ({ ...current, session_id: child.id }))
      const parts = yield* input.ops.resolvePromptParts(prompt)
      const timeout = flags.subagentTimeoutMs ?? DEFAULT_AGENT_JOB_ITEM_TIMEOUT_MS
      const result = yield* input.ops
        .prompt({
          messageID: MessageID.ascending(),
          sessionID: child.id,
          model: input.model,
          agent: next.name,
          tools: {
            ...(next.permission.some((rule) => rule.permission === "todowrite") ? {} : { todowrite: false }),
            ...(next.permission.some((rule) => rule.permission === "task") ? {} : { task: false }),
            ...Object.fromEntries((cfg.experimental?.primary_tools ?? []).map((tool) => [tool, false])),
          },
          parts,
        })
        .pipe(
          Effect.timeoutOrElse({
            duration: `${timeout} millis`,
            orElse: () =>
              Effect.fail(
                new Error(
                  `Agent job item ${item.index + 1} timed out after ${timeout}ms without completing. The child session was interrupted.`,
                ),
              ),
          }),
        )
      yield* updateItem(id, item.index, (current, now) => ({
        ...current,
        status: "completed",
        output: result.parts.findLast((part) => part.type === "text")?.text ?? "",
        last_activity_at: now,
        completed_at: now,
      }))
    })

    const run = Effect.fn("AgentJob.run")(function* (id: string, input: StartInput) {
      yield* Effect.forEach(
        input.items.map((item, index) => ({ index, status: "queued" as const, item })),
        (item) =>
          runItem(id, input, item).pipe(
            Effect.catchCause((cause) =>
              updateItem(id, item.index, (current, now) => ({
                ...current,
                status: "error",
                error: errorText(Cause.squash(cause)),
                last_activity_at: now,
                completed_at: now,
              })).pipe(Effect.asVoid),
            ),
          ),
        { concurrency: input.max_concurrency },
      )
      yield* finish(id)
    })

    const start: Interface["start"] = Effect.fn("AgentJob.start")(function* (input) {
      if (!input.items.length) return yield* Effect.die(new Error("agent_job_start requires at least one item"))
      const delegation = normalizeDelegation({
        subagentType: input.subagent_type,
        description: input.subagent_description ?? "",
        prompt: input.prompt_template,
        subagentPrompt: input.subagent_prompt,
        subagentDescription: input.subagent_description,
        baseSubagentType: input.base_subagent_type,
      })
      const nextInput = {
        ...input,
        subagent_type: delegation.subagentType,
        subagent_prompt: delegation.subagentPrompt,
        subagent_description: delegation.subagentDescription,
        base_subagent_type: delegation.baseSubagentType,
      }
      const next = yield* resolveSubagent({
        agents,
        subagentType: nextInput.subagent_type,
        prompt: nextInput.subagent_prompt,
        description: nextInput.subagent_description,
        baseSubagentType: nextInput.base_subagent_type,
      }).pipe(Effect.catchCause((cause) => Effect.die(Cause.squash(cause))))
      if (!next) return yield* Effect.die(new Error(`Unknown agent type: ${nextInput.subagent_type}`))
      const s = yield* InstanceState.get(state)
      const now = yield* Clock.currentTimeMillis
      const job = {
        id: Identifier.ascending("job"),
        status: "running" as const,
        subagent_type: nextInput.subagent_type,
        max_concurrency: nextInput.max_concurrency,
        parent_session_id: nextInput.parent_session_id,
        created_at: now,
        updated_at: now,
        total: nextInput.items.length,
        running: 0,
        completed: 0,
        error: 0,
        items: nextInput.items.map((item, index) => ({ index, status: "queued" as const, item })),
      }
      yield* SynchronizedRef.update(s.jobs, (jobs) => new Map(jobs).set(job.id, job))
      const instance = yield* InstanceRef
      const workspace = yield* WorkspaceRef
      yield* attachWith(run(job.id, nextInput), { instance, workspace }).pipe(
        Effect.forkIn(s.scope, { startImmediately: true }),
      )
      return snapshot(job)
    })

    return Service.of({ list, get, start })
  }),
)

export const defaultLayer = layer.pipe(
  Layer.provide(Agent.defaultLayer),
  Layer.provide(Config.defaultLayer),
  Layer.provide(Session.defaultLayer),
  Layer.provide(RuntimeFlags.defaultLayer),
)

export * as AgentJob from "./job"
