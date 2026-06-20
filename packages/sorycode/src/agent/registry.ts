import { InstanceState } from "@/effect/instance-state"
import { NonNegativeInt, optionalOmitUndefined } from "@sorycode-ai/core/schema"
import { Clock, Context, Effect, Layer, Schema, SynchronizedRef, Types } from "effect"
import { ModelID, ProviderID } from "../provider/schema"
import { SessionID } from "../session/schema"

export const Status = Schema.Literals(["running", "completed", "error", "cancelled"])
export type Status = Schema.Schema.Type<typeof Status>

export const Model = Schema.Struct({
  modelID: ModelID,
  providerID: ProviderID,
  variant: optionalOmitUndefined(Schema.String),
})
export type Model = Types.DeepMutable<Schema.Schema.Type<typeof Model>>

const Time = Schema.Struct({
  created: NonNegativeInt,
  updated: NonNegativeInt,
  closed: optionalOmitUndefined(NonNegativeInt),
})

export const Info = Schema.Struct({
  id: SessionID,
  sessionID: SessionID,
  parentSessionID: SessionID,
  name: Schema.String,
  type: Schema.String,
  status: Status,
  description: optionalOmitUndefined(Schema.String),
  lastMessage: optionalOmitUndefined(Schema.String),
  model: optionalOmitUndefined(Model),
  time: Time,
}).annotate({ identifier: "SubagentRegistryEntry" })
export type Info = Types.DeepMutable<Schema.Schema.Type<typeof Info>>

export type RegisterInput = {
  sessionID: SessionID
  parentSessionID: SessionID
  type: string
  name?: string
  status?: Status
  description?: string
  lastMessage?: string
  model?: Model
}

export type UpdateInput = {
  sessionID: SessionID
  status?: Status
  description?: string
  lastMessage?: string
  model?: Model
}

export type CloseInput = {
  sessionID: SessionID
  status?: Exclude<Status, "running">
  description?: string
  lastMessage?: string
}

export type ListInput = {
  parentSessionID?: SessionID
  sessionID?: SessionID
  status?: Status | Status[]
}

export interface Interface {
  readonly list: (input?: ListInput) => Effect.Effect<Info[]>
  readonly register: (input: RegisterInput) => Effect.Effect<Info>
  readonly update: (input: UpdateInput) => Effect.Effect<Info | undefined>
  readonly close: (input: CloseInput) => Effect.Effect<Info | undefined>
  readonly read: (sessionID: SessionID) => Effect.Effect<Info | undefined>
}

export class Service extends Context.Service<Service, Interface>()("@sorycode/SubagentRegistry") {}

type State = {
  agents: SynchronizedRef.SynchronizedRef<Map<SessionID, Info>>
}

function snapshot(info: Info): Info {
  return {
    ...info,
    time: { ...info.time },
    ...(info.model ? { model: { ...info.model } } : {}),
  }
}

function matches(input: ListInput | undefined, info: Info) {
  if (input?.sessionID && info.sessionID !== input.sessionID) return false
  if (input?.parentSessionID && info.parentSessionID !== input.parentSessionID) return false
  if (!input?.status) return true
  if (Array.isArray(input.status)) return input.status.includes(info.status)
  return info.status === input.status
}

export const layer = Layer.effect(
  Service,
  Effect.gen(function* () {
    const state = yield* InstanceState.make<State>(
      Effect.fn("SubagentRegistry.state")(function* () {
        return { agents: yield* SynchronizedRef.make(new Map()) }
      }),
    )

    const read: Interface["read"] = Effect.fn("SubagentRegistry.read")(function* (sessionID) {
      const info = (yield* SynchronizedRef.get((yield* InstanceState.get(state)).agents)).get(sessionID)
      if (!info) return
      return snapshot(info)
    })

    const list: Interface["list"] = Effect.fn("SubagentRegistry.list")(function* (input) {
      return Array.from((yield* SynchronizedRef.get((yield* InstanceState.get(state)).agents)).values())
        .filter((info) => matches(input, info))
        .map(snapshot)
    })

    const register: Interface["register"] = Effect.fn("SubagentRegistry.register")(function* (input) {
      const now = yield* Clock.currentTimeMillis
      return yield* SynchronizedRef.modify(
        (yield* InstanceState.get(state)).agents,
        (agents): readonly [Info, Map<SessionID, Info>] => {
          const existing = agents.get(input.sessionID)
          const next: Info = {
            id: input.sessionID,
            sessionID: input.sessionID,
            parentSessionID: input.parentSessionID,
            name: input.name ?? input.type,
            type: input.type,
            status: input.status ?? "running",
            description: input.description ?? existing?.description,
            lastMessage: input.lastMessage ?? existing?.lastMessage,
            model: input.model ?? existing?.model,
            time: {
              created: existing?.time.created ?? now,
              updated: now,
              closed: input.status && input.status !== "running" ? (existing?.time.closed ?? now) : existing?.time.closed,
            },
          }
          return [snapshot(next), new Map(agents).set(input.sessionID, next)]
        },
      )
    })

    const update: Interface["update"] = Effect.fn("SubagentRegistry.update")(function* (input) {
      const now = yield* Clock.currentTimeMillis
      return yield* SynchronizedRef.modify(
        (yield* InstanceState.get(state)).agents,
        (agents): readonly [Info | undefined, Map<SessionID, Info>] => {
          const existing = agents.get(input.sessionID)
          if (!existing) return [undefined, agents]
          const next: Info = {
            ...existing,
            ...(input.status ? { status: input.status } : {}),
            ...(input.description !== undefined ? { description: input.description } : {}),
            ...(input.lastMessage !== undefined ? { lastMessage: input.lastMessage } : {}),
            ...(input.model !== undefined ? { model: input.model } : {}),
            time: {
              ...existing.time,
              updated: now,
              closed: input.status && input.status !== "running" ? (existing.time.closed ?? now) : existing.time.closed,
            },
          }
          return [snapshot(next), new Map(agents).set(input.sessionID, next)]
        },
      )
    })

    const close: Interface["close"] = Effect.fn("SubagentRegistry.close")(function* (input) {
      const now = yield* Clock.currentTimeMillis
      return yield* SynchronizedRef.modify(
        (yield* InstanceState.get(state)).agents,
        (agents): readonly [Info | undefined, Map<SessionID, Info>] => {
          const existing = agents.get(input.sessionID)
          if (!existing) return [undefined, agents]
          const next: Info = {
            ...existing,
            status: input.status ?? "completed",
            ...(input.description !== undefined ? { description: input.description } : {}),
            ...(input.lastMessage !== undefined ? { lastMessage: input.lastMessage } : {}),
            time: {
              ...existing.time,
              updated: now,
              closed: existing.time.closed ?? now,
            },
          }
          return [snapshot(next), new Map(agents).set(input.sessionID, next)]
        },
      )
    })

    return Service.of({ list, register, update, close, read })
  }),
)

export const defaultLayer = layer

export * as SubagentRegistry from "./registry"
