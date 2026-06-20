import { afterEach, describe, expect } from "bun:test"
import { Agent } from "@/agent/agent"
import { AgentJob } from "@/agent/job"
import { ModelID, ProviderID } from "@/provider/schema"
import { Session } from "@/session/session"
import { MessageV2 } from "@/session/message-v2"
import type { SessionPrompt } from "@/session/prompt"
import { MessageID, PartID } from "@/session/schema"
import { AgentJobStartTool } from "@/tool/agent_job_start"
import { AgentJobStatusTool } from "@/tool/agent_job_status"
import { Truncate } from "@/tool/truncate"
import type { Tool } from "@/tool/tool"
import { Deferred, Effect, Layer, Queue, Ref } from "effect"
import { disposeAllInstances } from "../fixture/fixture"
import { awaitWithTimeout, pollWithTimeout, testEffect } from "../lib/effect"

afterEach(async () => {
  await disposeAllInstances()
})

const ref = {
  providerID: ProviderID.make("test"),
  modelID: ModelID.make("test-model"),
}

const layer = Layer.mergeAll(Agent.defaultLayer, AgentJob.defaultLayer, Session.defaultLayer, Truncate.defaultLayer)
const it = testEffect(layer)

const seed = Effect.fn("AgentJobToolTest.seed")(function* () {
  const sessions = yield* Session.Service
  const chat = yield* sessions.create({ title: "Agent job parent" })
  const user = yield* sessions.updateMessage({
    id: MessageID.ascending(),
    role: "user",
    sessionID: chat.id,
    agent: "build",
    model: ref,
    time: { created: Date.now() },
  })
  const assistant: MessageV2.Assistant = {
    id: MessageID.ascending(),
    role: "assistant",
    parentID: user.id,
    sessionID: chat.id,
    mode: "build",
    agent: "build",
    cost: 0,
    path: { cwd: "/tmp", root: "/tmp" },
    tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
    modelID: ref.modelID,
    providerID: ref.providerID,
    time: { created: Date.now() },
  }
  yield* sessions.updateMessage(assistant)
  return { chat, assistant }
})

function reply(input: SessionPrompt.PromptInput, text: string): MessageV2.WithParts {
  const id = MessageID.ascending()
  return {
    info: {
      id,
      role: "assistant",
      parentID: input.messageID ?? MessageID.ascending(),
      sessionID: input.sessionID,
      mode: input.agent ?? "general",
      agent: input.agent ?? "general",
      cost: 0,
      path: { cwd: "/tmp", root: "/tmp" },
      tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
      modelID: input.model?.modelID ?? ref.modelID,
      providerID: input.model?.providerID ?? ref.providerID,
      time: { created: Date.now() },
      finish: "stop",
    },
    parts: [
      {
        id: PartID.ascending(),
        messageID: id,
        sessionID: input.sessionID,
        type: "text",
        text,
      },
    ],
  }
}

function textPart(input: SessionPrompt.PromptInput) {
  return input.parts.find((part) => part.type === "text")?.text ?? ""
}

function promptOps(
  run: (input: SessionPrompt.PromptInput) => Effect.Effect<MessageV2.WithParts, unknown>,
): AgentJob.PromptOps {
  return {
    resolvePromptParts: (template) => Effect.succeed([{ type: "text" as const, text: template }]),
    prompt: run,
  }
}

function context(input: {
  sessionID: Tool.Context["sessionID"]
  messageID: Tool.Context["messageID"]
  promptOps: AgentJob.PromptOps
  ask?: Tool.Context["ask"]
}) {
  return {
    sessionID: input.sessionID,
    messageID: input.messageID,
    agent: "build",
    abort: new AbortController().signal,
    messages: [],
    metadata: () => Effect.void,
    ask: input.ask ?? (() => Effect.void),
    extra: { promptOps: input.promptOps },
  } satisfies Tool.Context
}

const waitForJob = Effect.fn("AgentJobToolTest.waitForJob")(function* (agent_job_id: string) {
  const status = yield* AgentJobStatusTool
  const def = yield* status.init()
  return yield* pollWithTimeout(
    def
      .execute(
        { agent_job_id },
        {
          sessionID: "ses_status" as Tool.Context["sessionID"],
          messageID: MessageID.ascending(),
          agent: "build",
          abort: new AbortController().signal,
          messages: [],
          metadata: () => Effect.void,
          ask: () => Effect.void,
        },
      )
      .pipe(Effect.map((result) => (result.metadata.state === "running" ? undefined : result))),
    "timed out waiting for agent job",
  )
})

describe("tool.agent_job", () => {
  it.instance(
    "starts multiple items, respects max_concurrency, and reports list and job status",
    () =>
      Effect.gen(function* () {
        const start = yield* AgentJobStartTool
        const status = yield* AgentJobStatusTool
        const startDef = yield* start.init()
        const statusDef = yield* status.init()
        const { chat, assistant } = yield* seed()
        const release = yield* Deferred.make<void>()
        const started = yield* Queue.unbounded<string>()
        const counters = yield* Ref.make({ running: 0, max: 0, prompts: 0 })

        const result = yield* startDef.execute(
          {
            items: [{ name: "alpha" }, { name: "beta" }, { name: "gamma" }],
            prompt_template: "Process {{index}}/{{total}} {{item.name}}",
            max_concurrency: 2,
            subagent_type: "general",
          },
          context({
            sessionID: chat.id,
            messageID: assistant.id,
            promptOps: promptOps((input) =>
              Effect.gen(function* () {
                const prompt = textPart(input)
                yield* Ref.update(counters, (current) => ({
                  running: current.running + 1,
                  max: Math.max(current.max, current.running + 1),
                  prompts: current.prompts + 1,
                }))
                yield* Queue.offer(started, prompt)
                yield* Deferred.await(release)
                yield* Ref.update(counters, (current) => ({ ...current, running: current.running - 1 }))
                return reply(input, `done ${prompt}`)
              }),
            ),
          }),
        )

        expect(result.output).toContain("state: running")
        expect(result.output).toContain("total: 3")
        expect(result.metadata.max_concurrency).toBe(2)

        yield* awaitWithTimeout(Queue.take(started), "timed out waiting for first item")
        yield* awaitWithTimeout(Queue.take(started), "timed out waiting for second item")

        const running = yield* statusDef.execute(
          { agent_job_id: result.metadata.agent_job_id },
          context({
            sessionID: chat.id,
            messageID: assistant.id,
            promptOps: promptOps((input) => Effect.succeed(reply(input, "unused"))),
          }),
        )
        expect(running.metadata.running).toBe(2)
        expect(running.metadata.completed).toBe(0)
        expect(running.output).toContain("max_concurrency: 2")
        expect(running.output).toContain("inactive_ms:")
        expect(running.output).toContain("last_activity_at:")

        yield* Deferred.succeed(release, undefined)
        const completed = yield* waitForJob(result.metadata.agent_job_id)
        const finalCounters = yield* Ref.get(counters)
        const listed = yield* statusDef.execute(
          {},
          context({
            sessionID: chat.id,
            messageID: assistant.id,
            promptOps: promptOps((input) => Effect.succeed(reply(input, "unused"))),
          }),
        )

        expect(finalCounters.max).toBe(2)
        expect(finalCounters.prompts).toBe(3)
        expect(completed.metadata.state).toBe("completed")
        expect(completed.metadata.total).toBe(3)
        expect(completed.metadata.completed).toBe(3)
        expect(completed.output).toContain("1. state: completed")
        expect(completed.output).toContain("result: done Process 1/3 alpha")
        expect(completed.output).toContain("result: done Process 3/3 gamma")
        expect(listed.output).toContain("agent_jobs: 1")
        expect(listed.output).toContain(`agent_job_id: ${result.metadata.agent_job_id}`)
        expect(listed.output).toContain("completed: 3")
      }),
    15_000,
  )

  it.instance("reports item output and item errors", () =>
    Effect.gen(function* () {
      const start = yield* AgentJobStartTool
      const startDef = yield* start.init()
      const { chat, assistant } = yield* seed()

      const result = yield* startDef.execute(
        {
          items: [{ name: "ok" }, { name: "fail" }],
          prompt_template: "Handle {{item.name}}",
          max_concurrency: 2,
          subagent_type: "general",
        },
        context({
          sessionID: chat.id,
          messageID: assistant.id,
          promptOps: promptOps((input) =>
            textPart(input).includes("fail")
              ? Effect.fail(new Error("boom fail item"))
              : Effect.succeed(reply(input, `output ${textPart(input)}`)),
          ),
        }),
      )

      const failed = yield* waitForJob(result.metadata.agent_job_id)

      expect(failed.metadata.state).toBe("error")
      expect(failed.metadata.completed).toBe(1)
      expect(failed.metadata.error).toBe(1)
      expect(failed.output).toContain("1. state: completed")
      expect(failed.output).toContain("result: output Handle ok")
      expect(failed.output).toContain("2. state: error")
      expect(failed.output).toContain("error: boom fail item")
    }),
  )

  it.instance("creates a temporary batch subagent from subagent_prompt", () =>
    Effect.gen(function* () {
      const start = yield* AgentJobStartTool
      const startDef = yield* start.init()
      const agents = yield* Agent.Service
      const { chat, assistant } = yield* seed()
      const seenAgent = yield* Ref.make("")

      const result = yield* startDef.execute(
        {
          items: [{ name: "alpha" }],
          prompt_template: "Audit {{item.name}}",
          max_concurrency: 1,
          subagent_type: "batch-auditor",
          subagent_prompt: "You are a focused batch auditor. Return risks only.",
          subagent_description: "Audit batch items",
          base_subagent_type: "code-reviewer",
        },
        context({
          sessionID: chat.id,
          messageID: assistant.id,
          promptOps: promptOps((input) =>
            Ref.set(seenAgent, input.agent ?? "").pipe(Effect.andThen(Effect.succeed(reply(input, "risk ok")))),
          ),
        }),
      )

      const completed = yield* waitForJob(result.metadata.agent_job_id)
      const dynamic = yield* agents.get("batch-auditor")

      expect(yield* Ref.get(seenAgent)).toBe("batch-auditor")
      expect(dynamic?.prompt).toBe("You are a focused batch auditor. Return risks only.")
      expect(dynamic?.mode).toBe("subagent")
      expect(dynamic?.hidden).toBe(true)
      expect(completed.metadata.state).toBe("completed")
      expect(completed.output).toContain("result: risk ok")
    }),
  )

  it.instance("auto-specializes generic native batch delegation without a temporary subagent prompt", () =>
    Effect.gen(function* () {
      const start = yield* AgentJobStartTool
      const startDef = yield* start.init()
      const agents = yield* Agent.Service
      const { chat, assistant } = yield* seed()
      const seenAgent = yield* Ref.make("")

      const result = yield* startDef.execute(
        {
          items: [{ name: "alpha" }],
          prompt_template: "Map project architecture for {{item.name}}",
          max_concurrency: 1,
          subagent_type: "explore",
        },
        context({
          sessionID: chat.id,
          messageID: assistant.id,
          promptOps: promptOps((input) =>
            Ref.set(seenAgent, input.agent ?? "").pipe(Effect.andThen(Effect.succeed(reply(input, "mapped")))),
          ),
        }),
      )

      const completed = yield* waitForJob(result.metadata.agent_job_id)
      const dynamic = yield* agents.get("auto-map-project-architecture-item-name")

      expect(yield* Ref.get(seenAgent)).toBe("auto-map-project-architecture-item-name")
      expect(dynamic?.prompt).toContain("Role herite: explore")
      expect(dynamic?.prompt).toContain("Map project architecture for {{item.name}}")
      expect(result.metadata.subagent_type).toBe("auto-map-project-architecture-item-name")
      expect(completed.metadata.state).toBe("completed")
      expect(completed.output).toContain("result: mapped")
    }),
  )

  it.instance("repairs direct auto batch delegation without a temporary subagent prompt", () =>
    Effect.gen(function* () {
      const start = yield* AgentJobStartTool
      const startDef = yield* start.init()
      const agents = yield* Agent.Service
      const { chat, assistant } = yield* seed()
      const seenAgent = yield* Ref.make("")

      const result = yield* startDef.execute(
        {
          items: [{ name: "alpha" }],
          prompt_template: "Explore core gateway for {{item.name}}",
          max_concurrency: 1,
          subagent_type: "auto-explorer-core-gateway",
        },
        context({
          sessionID: chat.id,
          messageID: assistant.id,
          promptOps: promptOps((input) =>
            Ref.set(seenAgent, input.agent ?? "").pipe(Effect.andThen(Effect.succeed(reply(input, "mapped")))),
          ),
        }),
      )

      const completed = yield* waitForJob(result.metadata.agent_job_id)
      const dynamic = yield* agents.get("auto-explorer-core-gateway")

      expect(yield* Ref.get(seenAgent)).toBe("auto-explorer-core-gateway")
      expect(dynamic?.prompt).toContain("Role herite: explore")
      expect(dynamic?.prompt).toContain("Explore core gateway for {{item.name}}")
      expect(result.metadata.subagent_type).toBe("auto-explorer-core-gateway")
      expect(completed.metadata.state).toBe("completed")
      expect(completed.output).toContain("result: mapped")
    }),
  )

  it.instance("auto-specializes generic native batch delegation with subagent_prompt without overwriting native agent", () =>
    Effect.gen(function* () {
      const start = yield* AgentJobStartTool
      const startDef = yield* start.init()
      const agents = yield* Agent.Service
      const before = yield* agents.get("general")
      const { chat, assistant } = yield* seed()
      const seenAgent = yield* Ref.make("")

      const result = yield* startDef.execute(
        {
          items: [{ name: "alpha" }],
          prompt_template: "Audit {{item.name}}",
          max_concurrency: 1,
          subagent_type: "general",
          subagent_prompt: "You are a custom batch auditor. Return facts only.",
        },
        context({
          sessionID: chat.id,
          messageID: assistant.id,
          promptOps: promptOps((input) =>
            Ref.set(seenAgent, input.agent ?? "").pipe(Effect.andThen(Effect.succeed(reply(input, "batch ok")))),
          ),
        }),
      )

      const completed = yield* waitForJob(result.metadata.agent_job_id)
      const dynamic = yield* agents.get("auto-audit-item-name")
      const after = yield* agents.get("general")
      const jobs = yield* AgentJob.Service
      const job = yield* jobs.get(result.metadata.agent_job_id)
      const sessions = yield* Session.Service
      const child = job?.items[0]?.session_id ? yield* sessions.get(job.items[0].session_id) : undefined

      expect(yield* Ref.get(seenAgent)).toBe("auto-audit-item-name")
      expect(dynamic?.prompt).toBe("You are a custom batch auditor. Return facts only.")
      expect(after?.native).toBe(before?.native)
      expect(after?.prompt).toBe(before?.prompt)
      expect(child?.agent).toBe("auto-audit-item-name")
      expect(result.metadata.subagent_type).toBe("auto-audit-item-name")
      expect(completed.metadata.state).toBe("completed")
    }),
  )

  it.instance("asks permission for both requested and auto-specialized batch subagent names", () =>
    Effect.gen(function* () {
      const start = yield* AgentJobStartTool
      const startDef = yield* start.init()
      const { chat, assistant } = yield* seed()
      const calls: unknown[] = []

      yield* startDef.execute(
        {
          items: [{ name: "alpha" }],
          prompt_template: "Inspect {{item.name}}",
          max_concurrency: 1,
          subagent_type: "general",
        },
        context({
          sessionID: chat.id,
          messageID: assistant.id,
          promptOps: promptOps((input) => Effect.succeed(reply(input, "ok"))),
          ask: (input) =>
            Effect.sync(() => {
              calls.push(input)
            }),
        }),
      )

      expect(calls[0]).toMatchObject({
        permission: "task",
        patterns: ["auto-inspect-item-name", "general"],
        metadata: {
          subagent_type: "auto-inspect-item-name",
          requested_subagent_type: "general",
        },
      })
    }),
  )

  it.instance("returns not_found for an unknown job id", () =>
    Effect.gen(function* () {
      const status = yield* AgentJobStatusTool
      const def = yield* status.init()
      const { chat, assistant } = yield* seed()

      const result = yield* def.execute(
        { agent_job_id: "job_missing" },
        context({
          sessionID: chat.id,
          messageID: assistant.id,
          promptOps: promptOps((input) => Effect.succeed(reply(input, "unused"))),
        }),
      )

      expect(result.metadata).toMatchObject({ agent_job_id: "job_missing", state: "not_found" })
      expect(result.output).toContain("state: not_found")
      expect(result.output).toContain("Agent job not found.")
    }),
  )
})
