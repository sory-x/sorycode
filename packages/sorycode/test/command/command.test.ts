import { describe, expect } from "bun:test"
import { Effect, Layer } from "effect"
import { Command, hints } from "../../src/command"
import { Config } from "../../src/config/config"
import { MCP } from "../../src/mcp"
import { Skill } from "../../src/skill"
import { CrossSpawnSpawner } from "@sorycode-ai/core/cross-spawn-spawner"
import { testEffect } from "../lib/effect"
import { emptyConsoleState } from "../../src/config/console-state"

const layer = Command.layer.pipe(
  Layer.provide(
    Layer.mock(Config.Service)({
      get: () => Effect.succeed({}),
      getGlobal: () => Effect.succeed({}),
      getConsoleState: () => Effect.succeed(emptyConsoleState),
      update: () => Effect.void,
      updateGlobal: () => Effect.succeed({ info: {}, changed: false }),
      invalidate: () => Effect.void,
      directories: () => Effect.succeed([]),
      waitForDependencies: () => Effect.void,
    }),
  ),
  Layer.provide(
    Layer.mock(MCP.Service)({
      status: () => Effect.succeed({}),
      clients: () => Effect.succeed({}),
      tools: () => Effect.succeed({}),
      prompts: () => Effect.succeed({}),
      resources: () => Effect.succeed({}),
      add: () => Effect.succeed({ status: {} }),
      connect: () => Effect.void,
      disconnect: () => Effect.void,
      getPrompt: () => Effect.succeed(undefined),
      readResource: () => Effect.succeed(undefined),
      startAuth: () => Effect.succeed({ authorizationUrl: "", oauthState: "" }),
      authenticate: () => Effect.succeed({ status: "disabled" as const }),
      finishAuth: () => Effect.succeed({ status: "disabled" as const }),
      removeAuth: () => Effect.void,
      supportsOAuth: () => Effect.succeed(false),
      hasStoredTokens: () => Effect.succeed(false),
      getAuthStatus: () => Effect.succeed("not_authenticated" as const),
    }),
  ),
  Layer.provide(
    Layer.mock(Skill.Service)({
      get: () => Effect.succeed(undefined),
      all: () => Effect.succeed([]),
      dirs: () => Effect.succeed([]),
      available: () => Effect.succeed([]),
    }),
  ),
  Layer.provide(CrossSpawnSpawner.defaultLayer),
)

const it = testEffect(layer)

describe("command", () => {
  it.effect("detects Gemini-style {{args}} command placeholders", () =>
    Effect.sync(() => {
      expect(hints("Review {{args}}")).toEqual(["{{args}}"])
    }),
  )

  it.instance("registers native hookify commands", () =>
    Effect.gen(function* () {
      const command = yield* Command.Service
      const names = (yield* command.list()).map((item) => item.name)
      expect(names).toContain("hookify")
      expect(names).toContain("hookify:list")
      expect(names).toContain("hookify:help")
      expect(names).toContain("plugin-dev")
      expect(names).toContain("plugin-dev:validate")
      expect(names).toContain("diff")
      expect(names).toContain("permissions")
      expect(names).toContain("policy")
      expect(names).toContain("policy:validate")
      expect(names).toContain("checkpoint")
      expect(names).toContain("checkpoint:save")
      expect(names).toContain("checkpoint:list")
      expect(names).toContain("checkpoint:resume")
      expect(names).toContain("checkpoint:delete")
      expect(names).toContain("restore")
      expect(names).toContain("ide")
      expect(names).toContain("memory")
      expect(names).toContain("agents")
      expect(names).toContain("subagents")
      expect(names).toContain("ps")
      expect(names).toContain("stop")
      expect(names).toContain("tools")
      expect(names).toContain("trust")

      const hookify = yield* command.get("hookify")
      expect(String(yield* Effect.promise(async () => hookify?.template))).toContain(".sorycode/hookify.")
      const pluginDev = yield* command.get("plugin-dev")
      expect(String(yield* Effect.promise(async () => pluginDev?.template))).toContain(".sorycode-plugin/plugin.json")
      const diff = yield* command.get("diff")
      expect(String(yield* Effect.promise(async () => diff?.template))).toContain("current git changes")
      const permissions = yield* command.get("permissions")
      expect(String(yield* Effect.promise(async () => permissions?.template))).toContain("permission precedence")
      const policy = yield* command.get("policy")
      expect(String(yield* Effect.promise(async () => policy?.template))).toContain("permission precedence")
      const restore = yield* command.get("restore")
      expect(String(yield* Effect.promise(async () => restore?.template))).toContain("restore points")
      const ide = yield* command.get("ide")
      expect(String(yield* Effect.promise(async () => ide?.template))).toContain("IDE companion")
      const memory = yield* command.get("memory")
      expect(String(yield* Effect.promise(async () => memory?.template))).toContain("SORYCODE.md")
      const ps = yield* command.get("ps")
      expect(String(yield* Effect.promise(async () => ps?.template))).toContain("process_status")
      const stop = yield* command.get("stop")
      expect(String(yield* Effect.promise(async () => stop?.template))).toContain("action: \"stop\"")
      const agents = yield* command.get("agents")
      expect(String(yield* Effect.promise(async () => agents?.template))).toContain("task_status")
      const tools = yield* command.get("tools")
      expect(String(yield* Effect.promise(async () => tools?.template))).toContain("tool orchestration")
      const trust = yield* command.get("trust")
      expect(String(yield* Effect.promise(async () => trust?.template))).toContain("workspace trust")
    }),
  )
})
