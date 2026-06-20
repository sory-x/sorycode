import { afterEach, expect } from "bun:test"
import { Effect } from "effect"
import { ModelID, ProviderID } from "../../src/provider/schema"
import { SessionID } from "../../src/session/schema"
import { SubagentRegistry } from "../../src/agent/registry"
import { disposeAllInstances } from "../fixture/fixture"
import { testEffect } from "../lib/effect"

const it = testEffect(SubagentRegistry.defaultLayer)

afterEach(async () => {
  await disposeAllInstances()
})

const parent = SessionID.make("ses_parent")
const general = SessionID.make("ses_general")
const explore = SessionID.make("ses_explore")

const model = {
  providerID: ProviderID.make("test"),
  modelID: ModelID.make("test-model"),
}

function load<A>(fn: (svc: SubagentRegistry.Interface) => Effect.Effect<A>) {
  return SubagentRegistry.Service.use(fn)
}

it.instance("registers and reads a subagent by session", () =>
  Effect.gen(function* () {
    const entry = yield* load((svc) =>
      svc.register({
        sessionID: general,
        parentSessionID: parent,
        type: "general",
        description: "inspect the cache",
        lastMessage: "starting",
        model,
      }),
    )
    const stored = yield* load((svc) => svc.read(general))

    expect(entry.id).toBe(general)
    expect(entry.sessionID).toBe(general)
    expect(entry.parentSessionID).toBe(parent)
    expect(entry.name).toBe("general")
    expect(entry.type).toBe("general")
    expect(entry.status).toBe("running")
    expect(entry.description).toBe("inspect the cache")
    expect(entry.lastMessage).toBe("starting")
    expect(stored).toEqual(entry)
  }),
)

it.instance("lists by parent and status in creation order", () =>
  Effect.gen(function* () {
    yield* load((svc) =>
      svc.register({
        sessionID: general,
        parentSessionID: parent,
        type: "general",
      }),
    )
    yield* load((svc) =>
      svc.register({
        sessionID: explore,
        parentSessionID: parent,
        type: "explore",
        status: "completed",
      }),
    )

    const all = yield* load((svc) => svc.list({ parentSessionID: parent }))
    const closed = yield* load((svc) => svc.list({ parentSessionID: parent, status: ["completed", "error"] }))

    expect(all.map((entry) => entry.sessionID)).toEqual([general, explore])
    expect(closed.map((entry) => entry.sessionID)).toEqual([explore])
  }),
)

it.instance("updates and closes existing entries", () =>
  Effect.gen(function* () {
    yield* load((svc) =>
      svc.register({
        sessionID: general,
        parentSessionID: parent,
        type: "general",
      }),
    )
    const updated = yield* load((svc) => svc.update({ sessionID: general, lastMessage: "halfway" }))
    const closed = yield* load((svc) => svc.close({ sessionID: general, status: "error", lastMessage: "failed" }))

    expect(updated?.status).toBe("running")
    expect(updated?.lastMessage).toBe("halfway")
    expect(closed?.status).toBe("error")
    expect(closed?.lastMessage).toBe("failed")
    expect(closed?.time.closed).toBeGreaterThanOrEqual(closed?.time.created ?? 0)
  }),
)

it.instance("returns snapshots instead of mutable registry entries", () =>
  Effect.gen(function* () {
    const entry = yield* load((svc) =>
      svc.register({
        sessionID: general,
        parentSessionID: parent,
        type: "general",
        model,
      }),
    )
    entry.lastMessage = "mutated"
    if (entry.model) entry.model.modelID = ModelID.make("changed")

    const stored = yield* load((svc) => svc.read(general))

    expect(stored?.lastMessage).toBeUndefined()
    expect(stored?.model?.modelID).toBe(model.modelID)
  }),
)
