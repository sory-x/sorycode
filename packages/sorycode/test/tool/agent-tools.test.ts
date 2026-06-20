import { afterEach, describe, expect } from "bun:test"
import { Effect, Layer } from "effect"
import { Agent } from "@/agent/agent"
import { BackgroundJob } from "@/background/job"
import { Bus } from "@/bus"
import { Config } from "@/config/config"
import { RuntimeFlags } from "@/effect/runtime-flags"
import { Session } from "@/session/session"
import { MessageV2 } from "@/session/message-v2"
import { MessageID, PartID, SessionID } from "@/session/schema"
import { SessionRunState } from "@/session/run-state"
import { SessionStatus } from "@/session/status"
import { ModelID, ProviderID } from "@/provider/schema"
import { AgentCloseTool } from "@/tool/agent_close"
import { AgentListTool } from "@/tool/agent_list"
import { AgentSendTool } from "@/tool/agent_send"
import { AgentWaitTool } from "@/tool/agent_wait"
import type { TaskPromptOps } from "@/tool/task"
import { Tool } from "@/tool/tool"
import { Truncate } from "@/tool/truncate"
import { CrossSpawnSpawner } from "@sorycode-ai/core/cross-spawn-spawner"
import { disposeAllInstances } from "../fixture/fixture"
import { testEffect } from "../lib/effect"

afterEach(async () => {
  await disposeAllInstances()
})

const ref = {
  providerID: ProviderID.make("test"),
  modelID: ModelID.make("test-model"),
}

const layer = Layer.mergeAll(
  Agent.defaultLayer,
  BackgroundJob.defaultLayer,
  Bus.defaultLayer,
  Config.defaultLayer,
  CrossSpawnSpawner.defaultLayer,
  RuntimeFlags.layer({ experimentalBackgroundSubagents: true }),
  Session.defaultLayer,
  SessionRunState.defaultLayer,
  SessionStatus.defaultLayer,
  Truncate.defaultLayer,
)

const it = testEffect(layer)

const seed = Effect.fn("AgentToolsTest.seed")(function* () {
  const sessions = yield* Session.Service
  const chat = yield* sessions.create({ title: "Parent" })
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

function reply(input: { sessionID: SessionID; messageID?: MessageID; agent?: string }, text: string): MessageV2.WithParts {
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
      modelID: ref.modelID,
      providerID: ref.providerID,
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

function promptOps(text: string): TaskPromptOps {
  return {
    cancel: () => Effect.void,
    resolvePromptParts: (template) => Effect.succeed([{ type: "text", text: template }]),
    prompt: (input) => Effect.succeed(reply(input, text)),
    loop: (input) => Effect.succeed(reply({ sessionID: input.sessionID }, text)),
  }
}

function hangingPromptOps(): TaskPromptOps {
  return {
    ...promptOps("unused"),
    prompt: () => Effect.never,
  }
}

function context(input: { sessionID: SessionID; messageID: MessageID; promptOps?: TaskPromptOps }): Tool.Context {
  return {
    sessionID: input.sessionID,
    messageID: input.messageID,
    agent: "build",
    abort: new AbortController().signal,
    extra: input.promptOps ? { promptOps: input.promptOps } : undefined,
    messages: [],
    metadata: () => Effect.void,
    ask: () => Effect.void,
  }
}

describe("tool.agent tools", () => {
  it.instance("starts waits and lists a completed background agent", () =>
    Effect.gen(function* () {
      const parent = yield* seed()
      const send = yield* Tool.init(yield* AgentSendTool)
      const wait = yield* Tool.init(yield* AgentWaitTool)
      const list = yield* Tool.init(yield* AgentListTool)
      const ctx = context({
        sessionID: parent.chat.id,
        messageID: parent.assistant.id,
        promptOps: promptOps("background done"),
      })

      const sent = yield* send.execute(
        {
          description: "inspect cache",
          prompt: "look into cache behavior",
          subagent_type: "general",
        },
        ctx,
      )
      const agentID = sent.metadata.agent_id
      if (!agentID) throw new Error("agent_send did not return an agent_id")

      expect(sent.metadata.background).toBe(true)
      expect(sent.metadata.task_id).toBe(agentID)
      expect(sent.metadata.subagent_type).toBe("auto-inspect-cache")
      expect(sent.output).toContain("state: running")

      const waited = yield* wait.execute({ agent_id: agentID, timeout_ms: 1_000 }, ctx)

      expect(waited.metadata.state).toBe("completed")
      expect(waited.metadata.timed_out).toBe(false)
      expect(waited.output).toContain("state: completed")
      expect(waited.output).toContain("background done")

      const listed = yield* list.execute({ include_completed: true }, ctx)

      expect(listed.metadata.tasks).toBe(1)
      expect(listed.metadata.completed).toBe(1)
      expect(listed.output).toContain(`agent_id: ${agentID}`)
      expect(listed.output).toContain("subagent_type: auto-inspect-cache")
      expect(listed.output).toContain("result: background done")
    }),
  )

  it.instance("lists and closes a running background agent", () =>
    Effect.gen(function* () {
      const jobs = yield* BackgroundJob.Service
      const parent = yield* seed()
      const send = yield* Tool.init(yield* AgentSendTool)
      const list = yield* Tool.init(yield* AgentListTool)
      const close = yield* Tool.init(yield* AgentCloseTool)
      const ctx = context({
        sessionID: parent.chat.id,
        messageID: parent.assistant.id,
        promptOps: hangingPromptOps(),
      })

      const sent = yield* send.execute(
        {
          description: "watch worker",
          prompt: "stay running until closed",
          subagent_type: "general",
        },
        ctx,
      )
      const agentID = sent.metadata.agent_id
      if (!agentID) throw new Error("agent_send did not return an agent_id")

      const running = yield* list.execute({}, ctx)

      expect(running.metadata.tasks).toBe(1)
      expect(running.metadata.running).toBe(1)
      expect(running.output).toContain(`agent_id: ${agentID}`)
      expect(running.output).toContain("state: running")

      const closed = yield* close.execute({ agent_id: agentID }, ctx)

      expect(closed.metadata.state).toBe("cancelled")
      expect(closed.metadata.closed).toBe(true)
      expect(closed.output).toContain("state: cancelled")
      expect(closed.output).toContain("Agent was closed.")
      expect((yield* jobs.get(agentID))?.status).toBe("cancelled")
    }),
  )

  it.instance("reports not_found for missing agents", () =>
    Effect.gen(function* () {
      const parent = yield* seed()
      const wait = yield* Tool.init(yield* AgentWaitTool)
      const close = yield* Tool.init(yield* AgentCloseTool)
      const ctx = context({ sessionID: parent.chat.id, messageID: parent.assistant.id })
      const agentID = SessionID.make("ses_missing_agent")

      const waited = yield* wait.execute({ agent_id: agentID, timeout_ms: 1 }, ctx)
      const closed = yield* close.execute({ agent_id: agentID }, ctx)

      expect(waited.metadata.state).toBe("not_found")
      expect(waited.output).toContain("state: not_found")
      expect(waited.output).toContain(`Agent not found: ${agentID}`)
      expect(closed.metadata.state).toBe("not_found")
      expect(closed.metadata.closed).toBe(false)
      expect(closed.output).toContain("state: not_found")
      expect(closed.output).toContain(`Agent not found: ${agentID}`)
    }),
  )
})
