import { describe, expect } from "bun:test"
import { Effect, Layer } from "effect"
import type { Agent } from "../../src/agent/agent"
import { NamedError } from "@sorycode-ai/core/util/error"
import { Skill } from "../../src/skill"
import { Permission } from "../../src/permission"
import { SystemPrompt } from "../../src/session/system"
import { ModelID, ProviderID } from "../../src/provider/schema"
import type { Provider } from "../../src/provider/provider"
import { testEffect } from "../lib/effect"
import { provideTmpdirInstance } from "../fixture/fixture"
import { CrossSpawnSpawner } from "@sorycode-ai/core/cross-spawn-spawner"

const skills: Skill.Info[] = [
  {
    name: "zeta-skill",
    description: "Zeta skill.",
    location: "/tmp/zeta-skill/SKILL.md",
    content: "# zeta-skill",
  },
  {
    name: "alpha-skill",
    description: "Alpha skill.",
    location: "/tmp/alpha-skill/SKILL.md",
    content: "# alpha-skill",
  },
  {
    name: "middle-skill",
    description: "Middle skill.",
    location: "/tmp/middle-skill/SKILL.md",
    content: "# middle-skill",
  },
  {
    name: "manual-skill",
    location: "/tmp/manual-skill/SKILL.md",
    content: "# manual-skill",
  },
]

const build: Agent.Info = {
  name: "build",
  mode: "primary",
  permission: Permission.fromConfig({ "*": "allow" }),
  options: {},
}

const model = {
  id: ModelID.make("gpt-5-codex"),
  providerID: ProviderID.make("openai"),
  api: { id: "gpt-5-codex", url: "https://example.com", npm: "openai" },
  name: "GPT-5 Codex",
  capabilities: {
    temperature: true,
    reasoning: true,
    attachment: true,
    toolcall: true,
    input: { text: true, audio: false, image: true, video: false, pdf: true },
    output: { text: true, audio: false, image: false, video: false, pdf: false },
    interleaved: false,
  },
  cost: { input: 0, output: 0, cache: { read: 0, write: 0 } },
  limit: { context: 128000, output: 32000 },
  status: "active",
  options: {},
  headers: {},
  release_date: "2025-01-01",
} satisfies Provider.Model

const it = testEffect(
  Layer.mergeAll(
    CrossSpawnSpawner.defaultLayer,
    SystemPrompt.layer.pipe(
      Layer.provide(
        Layer.succeed(
          Skill.Service,
          Skill.Service.of({
            get: (name) => Effect.succeed(skills.find((skill) => skill.name === name)),
            all: () => Effect.succeed(skills),
            dirs: () => Effect.succeed([]),
            available: () => Effect.succeed(skills),
          }),
        ),
      ),
    ),
  ),
)

describe("session.system", () => {
  it.effect("environment includes durable memory extraction and consolidation rules", () =>
    provideTmpdirInstance((dir) =>
      Effect.gen(function* () {
        const prompt = yield* SystemPrompt.Service
        const output = (yield* prompt.environment(model))[0]

        expect(output).toContain("When the user asks to inspect, improve, initialize, or consolidate memory")
        expect(output).toContain("extract only durable facts")
        expect(output).toContain("garde ça")
        expect(output).toContain("mets ça dans ta mémoire")
        expect(output).toContain("Update an existing matching rule instead of appending a near-duplicate")
        expect(output).toContain("Prefer ")
        expect(output).toContain("SORYCODE.md for repo-wide SoryCode memory")
        expect(output).toContain("SORY.md already exists")
        const geminiCodeAssistPrompt = SystemPrompt.provider({
          ...model,
          providerID: ProviderID.make("gemini-code-assist"),
          api: { ...model.api, id: "gemini-2.5-flash", npm: "@ai-sdk/google" },
        })[0]
        expect(geminiCodeAssistPrompt).toContain("You are sorycode, an interactive CLI tool")
        expect(geminiCodeAssistPrompt).toContain("You MUST speak and respond in French")
        expect(geminiCodeAssistPrompt).toContain("Codebase exploration discipline")
        expect(geminiCodeAssistPrompt).toContain("not to enumerate every file and folder")
      }),
    ),
  )

  it.effect("environment tells models to respond in French", () =>
    provideTmpdirInstance((dir) =>
      Effect.gen(function* () {
        const prompt = yield* SystemPrompt.Service
        const output = (yield* prompt.environment(model))[0]

        expect(output).toContain("<language-policy>")
        expect(output).toContain("Always speak and respond in French")
        expect(output).toContain("even if the user writes in another language")
      }),
    ),
  )

  it.effect("environment tells models to inspect local workspace paths before asking", () =>
    provideTmpdirInstance((dir) =>
      Effect.gen(function* () {
        const prompt = yield* SystemPrompt.Service
        const output = (yield* prompt.environment(model))[0]

        expect(output).toContain("<workspace-policy>")
        expect(output).toContain("Treat bare file or directory names from the user as paths")
        expect(output).toContain("use tools to look for it before asking questions")
        expect(output).toContain("Do not ask the user to upload a zip")
      }),
    ),
  )

  it.effect("skills output is sorted by name and stable across calls", () =>
    Effect.gen(function* () {
      const prompt = yield* SystemPrompt.Service
      const first = yield* prompt.skills(build)
      const second = yield* prompt.skills(build)
      const output = first ?? (yield* Effect.fail(new NamedError.Unknown({ message: "missing skills output" })))

      expect(first).toBe(second)

      const alpha = output.indexOf("<name>alpha-skill</name>")
      const middle = output.indexOf("<name>middle-skill</name>")
      const zeta = output.indexOf("<name>zeta-skill</name>")

      expect(alpha).toBeGreaterThan(-1)
      expect(middle).toBeGreaterThan(alpha)
      expect(zeta).toBeGreaterThan(middle)
      expect(output).not.toContain("manual-skill")
    }),
  )
})
