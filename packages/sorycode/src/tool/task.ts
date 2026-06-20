import * as Tool from "./tool"
import DESCRIPTION from "./task.txt"
import { ToolJsonSchema } from "./json-schema"
import { BackgroundJob } from "@/background/job"
import { Bus } from "@/bus"
import { Session } from "@/session/session"
import { SessionID, MessageID } from "../session/schema"
import { MessageV2 } from "../session/message-v2"
import { Agent } from "../agent/agent"
import { deriveSubagentSessionPermission } from "../agent/subagent-permissions"
import { delegationPermissionPatterns, normalizeDelegation } from "../agent/delegation"
import { SubagentRegistry } from "../agent/registry"
import type { SessionPrompt } from "../session/prompt"
import { SessionStatus } from "@/session/status"
import { Config } from "@/config/config"
import { TuiEvent } from "@/cli/cmd/tui/event"
import { Cause, Effect, Exit, Option, Schema, Scope } from "effect"
import { EffectBridge } from "@/effect/bridge"
import { RuntimeFlags } from "@/effect/runtime-flags"
import { NonNegativeInt } from "@sorycode-ai/core/schema"

export interface TaskPromptOps {
  cancel(sessionID: SessionID): Effect.Effect<void>
  resolvePromptParts(template: string): Effect.Effect<SessionPrompt.PromptInput["parts"]>
  prompt(input: SessionPrompt.PromptInput): Effect.Effect<MessageV2.WithParts>
  loop(input: SessionPrompt.LoopInput): Effect.Effect<MessageV2.WithParts>
}

const id = "task"
const DEFAULT_SUBAGENT_TIMEOUT_MS = 20 * 60 * 1000

const BaseParameters = Schema.Struct({
  description: Schema.String.annotate({
    description: "A short (3-5 words) task label shown in task output and background status lists",
  }),
  prompt: Schema.String.annotate({
    description:
      "Detailed instructions for the spawned subagent. Include scope, expected final response, and verification expectations.",
  }),
  subagent_type: Schema.String.annotate({
    description:
      "The native or temporary agent role to use. Do not default to explore/general/code-reviewer; choose or create a role that exactly matches the delegated mission.",
  }),
  subagent_prompt: Schema.optional(Schema.String).annotate({
    description:
      "Optional full system prompt for a temporary mission-specific subagent. Provide this when no native agent exactly matches the needed role. Generic native roles are auto-specialized even when this prompt is provided. Include mission, scope, allowed tools, output format, and success criteria.",
  }),
  subagent_description: Schema.optional(Schema.String).annotate({
    description: "Optional description explaining when the temporary subagent created with subagent_prompt is useful.",
  }),
  base_subagent_type: Schema.optional(Schema.String).annotate({
    description:
      "Existing subagent whose permissions/model/settings should be inherited by a temporary subagent. Defaults to general.",
  }),
  task_id: Schema.optional(Schema.String).annotate({
    description:
      "Set this only for a followup to an existing task. The prior task_id resumes the same subagent session instead of spawning a fresh one.",
  }),
  command: Schema.optional(Schema.String).annotate({ description: "The command that triggered this task" }),
  fork_context: Schema.optional(
    Schema.Union([Schema.Literal("none"), Schema.Literal("all"), Schema.Literal("last")]),
  ).annotate({
    description:
      "Optional parent history to copy into a new subagent session: none (default), all, or last with fork_turns.",
  }),
  fork_turns: Schema.optional(NonNegativeInt).annotate({
    description:
      "When set, copy the last N parent user turns before the task call into a new subagent session. Implies fork_context=last.",
  }),
})

export const Parameters = Schema.Struct({
  description: Schema.String.annotate({
    description: "A short (3-5 words) task label shown in task output and background status lists",
  }),
  prompt: Schema.String.annotate({
    description:
      "Detailed instructions for the spawned subagent. Include scope, expected final response, and verification expectations.",
  }),
  subagent_type: Schema.String.annotate({
    description:
      "The native or temporary agent role to use. Do not default to explore/general/code-reviewer; choose or create a role that exactly matches the delegated mission.",
  }),
  subagent_prompt: Schema.optional(Schema.String).annotate({
    description:
      "Optional full system prompt for a temporary mission-specific subagent. Provide this when no native agent exactly matches the needed role. Generic native roles are auto-specialized even when this prompt is provided. Include mission, scope, allowed tools, output format, and success criteria.",
  }),
  subagent_description: Schema.optional(Schema.String).annotate({
    description: "Optional description explaining when the temporary subagent created with subagent_prompt is useful.",
  }),
  base_subagent_type: Schema.optional(Schema.String).annotate({
    description:
      "Existing subagent whose permissions/model/settings should be inherited by a temporary subagent. Defaults to general.",
  }),
  task_id: Schema.optional(Schema.String).annotate({
    description:
      "Set this only for a followup to an existing task. The prior task_id resumes the same subagent session instead of spawning a fresh one.",
  }),
  command: Schema.optional(Schema.String).annotate({ description: "The command that triggered this task" }),
  fork_context: Schema.optional(
    Schema.Union([Schema.Literal("none"), Schema.Literal("all"), Schema.Literal("last")]),
  ).annotate({
    description:
      "Optional parent history to copy into a new subagent session: none (default), all, or last with fork_turns.",
  }),
  fork_turns: Schema.optional(NonNegativeInt).annotate({
    description:
      "When set, copy the last N parent user turns before the task call into a new subagent session. Implies fork_context=last.",
  }),
  background: Schema.optional(Schema.Boolean).annotate({
    description:
      "When true, spawn the subagent in the background and return immediately with a task_id for task_status polling or waiting",
  }),
})

function output(sessionID: SessionID, text: string) {
  return [
    `task_id: ${sessionID} (for resuming to continue this task if needed)`,
    "",
    "<task_result>",
    text,
    "</task_result>",
  ].join("\n")
}

function backgroundOutput(sessionID: SessionID) {
  return [
    `task_id: ${sessionID} (for task_status polling, waiting, followup, or stop/close)`,
    "state: running",
    "",
    "<task_result>",
    "Background task started. SoryCode will notify this session automatically when it finishes. Continue useful non-overlapping work; use task_status only for an explicit user status request, a targeted wait, a follow-up, or a stop/close action.",
    "</task_result>",
  ].join("\n")
}

function backgroundMessage(input: {
  sessionID: SessionID
  description: string
  state: "completed" | "error"
  text: string
}) {
  const tag = input.state === "completed" ? "task_result" : "task_error"
  const title =
    input.state === "completed"
      ? `Background task completed: ${input.description}`
      : `Background task failed: ${input.description}`
  return [title, `task_id: ${input.sessionID}`, `state: ${input.state}`, "", `<${tag}>`, input.text, `</${tag}>`].join(
    "\n",
  )
}

function errorText(error: unknown) {
  if (error instanceof Error) return error.message
  return String(error)
}

function forkTurns(params: Schema.Schema.Type<typeof Parameters>) {
  if (params.fork_context === "none") return { enabled: false }
  if (params.fork_context === "all") return { enabled: true, turns: undefined }
  if (params.fork_turns !== undefined) return { enabled: true, turns: params.fork_turns }
  if (params.fork_context === "last") return { enabled: true, turns: 1 }
  return { enabled: false }
}

const resolveSubagent = Effect.fn("TaskTool.resolveSubagent")(function* (input: {
  agents: Agent.Interface
  subagentType: string
  prompt?: string
  description: string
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
  if (!base) {
    return yield* Effect.fail(new Error(`Base subagent not found: ${input.baseSubagentType ?? "general"}`))
  }

  return yield* input.agents.registerDynamic({
    ...base,
    name: input.subagentType,
    description: input.description,
    prompt: input.prompt,
    mode: "subagent",
    native: false,
    hidden: true,
  })
})

export const TaskTool = Tool.define(
  id,
  Effect.gen(function* () {
    const agent = yield* Agent.Service
    const background = yield* BackgroundJob.Service
    const bus = yield* Bus.Service
    const config = yield* Config.Service
    const sessions = yield* Session.Service
    const scope = yield* Scope.Scope
    const status = yield* SessionStatus.Service
    const flags = yield* RuntimeFlags.Service

    const run = Effect.fn("TaskTool.execute")(function* (
      params: Schema.Schema.Type<typeof Parameters>,
      ctx: Tool.Context,
    ) {
      const cfg = yield* config.get()
      const registry = Option.getOrUndefined(yield* Effect.serviceOption(SubagentRegistry.Service))
      const runInBackground = params.background === true
      if (runInBackground && !flags.experimentalBackgroundSubagents) {
        return yield* Effect.fail(new Error("Background subagents are disabled"))
      }
      const delegation = normalizeDelegation({
        subagentType: params.subagent_type,
        description: params.description,
        prompt: params.prompt,
        subagentPrompt: params.subagent_prompt,
        subagentDescription: params.subagent_description,
        baseSubagentType: params.base_subagent_type,
      })

      if (!ctx.extra?.bypassAgentCheck) {
        yield* ctx.ask({
          permission: id,
          patterns: delegationPermissionPatterns(params.subagent_type, delegation.subagentType),
          always: ["*"],
          metadata: {
            description: params.description,
            subagent_type: delegation.subagentType,
            requested_subagent_type: params.subagent_type,
          },
        })
      }

      const next = yield* resolveSubagent({
        agents: agent,
        subagentType: delegation.subagentType,
        prompt: delegation.subagentPrompt,
        description: delegation.subagentDescription ?? params.description,
        baseSubagentType: delegation.baseSubagentType,
      })
      if (!next) {
        return yield* Effect.fail(
          new Error(
            `Unknown agent type: ${delegation.subagentType}. Provide subagent_prompt to let SoryCode create a temporary agent, or use an existing agent type.`,
          ),
        )
      }

      const taskID = params.task_id
      const session = taskID
        ? yield* sessions.get(SessionID.make(taskID)).pipe(Effect.catchCause(() => Effect.succeed(undefined)))
        : undefined
      const parent = yield* sessions.get(ctx.sessionID)
      const parentAgent = parent.agent
        ? yield* agent.get(parent.agent).pipe(Effect.catchCause(() => Effect.succeed(undefined)))
        : undefined
      const msg = yield* MessageV2.get({ sessionID: ctx.sessionID, messageID: ctx.messageID }).pipe(Effect.orDie)
      if (msg.info.role !== "assistant") return yield* Effect.fail(new Error("Not an assistant message"))

      const model = next.model ?? {
        modelID: msg.info.modelID,
        providerID: msg.info.providerID,
      }
      const create = {
        parentID: ctx.sessionID,
        title: params.description + ` (@${next.name} subagent)`,
        agent: next.name,
        permission: [
          ...deriveSubagentSessionPermission({
            parentSessionPermission: parent.permission ?? [],
            parentAgent,
            subagent: next,
          }),
          ...(cfg.experimental?.primary_tools?.map((item) => ({
            pattern: "*",
            action: "allow" as const,
            permission: item,
          })) ?? []),
        ],
      }
      const fork = forkTurns(params)
      const nextSession =
        session ??
        (fork.enabled
          ? yield* sessions.fork({
              sessionID: ctx.sessionID,
              messageID: ctx.messageID,
              turns: fork.turns,
              ...create,
            })
          : yield* sessions.create(create))
      const metadata = {
        parentSessionId: ctx.sessionID,
        sessionId: nextSession.id,
        subagent_type: next.name,
        requested_subagent_type: params.subagent_type,
        model,
        ...(fork.enabled ? { forkContext: params.fork_context ?? "last", forkTurns: fork.turns } : {}),
        ...(runInBackground ? { background: true } : {}),
      }

      if (registry) {
        yield* registry.register({
          sessionID: nextSession.id,
          parentSessionID: ctx.sessionID,
          type: next.name,
          description: delegation.subagentDescription ?? params.description,
          lastMessage: params.prompt,
          model,
        })
      }

      yield* ctx.metadata({
        title: params.description,
        metadata,
      })

      const ops = ctx.extra?.promptOps as TaskPromptOps
      if (!ops) return yield* Effect.fail(new Error("TaskTool requires promptOps in ctx.extra"))
      const runCancel = yield* EffectBridge.make()

      const runTask = Effect.fn("TaskTool.runTask")(function* () {
        const parts = yield* ops.resolvePromptParts(params.prompt)
        const result = yield* ops.prompt({
          messageID: MessageID.ascending(),
          sessionID: nextSession.id,
          model: {
            modelID: model.modelID,
            providerID: model.providerID,
          },
          agent: next.name,
          tools: {
            ...(next.permission.some((rule) => rule.permission === "todowrite") ? {} : { todowrite: false }),
            ...(next.permission.some((rule) => rule.permission === id) ? {} : { task: false }),
            ...Object.fromEntries((cfg.experimental?.primary_tools ?? []).map((item) => [item, false])),
          },
          parts,
        })
        const text = result.parts.findLast((item) => item.type === "text")?.text ?? ""
        if (registry) yield* registry.close({ sessionID: nextSession.id, status: "completed", lastMessage: text })
        return text
      })
      const cancelSubagent = Effect.fn("TaskTool.cancelSubagent")(function* () {
        yield* ops.cancel(nextSession.id).pipe(Effect.ignore)
        if (registry)
          yield* registry.close({
            sessionID: nextSession.id,
            status: "cancelled",
            lastMessage: "Task was cancelled.",
          })
      })
      const runTaskWithTimeout = Effect.fn("TaskTool.runTaskWithTimeout")(function* () {
        const timeout = flags.subagentTimeoutMs ?? DEFAULT_SUBAGENT_TIMEOUT_MS
        return yield* runTask().pipe(
          Effect.onInterrupt(() => cancelSubagent()),
          Effect.timeoutOrElse({
            duration: `${timeout} millis`,
            orElse: () =>
              ops.cancel(nextSession.id).pipe(
                Effect.andThen(
                  registry
                    ? registry.close({
                        sessionID: nextSession.id,
                        status: "error",
                        lastMessage: `Subagent timed out after ${timeout}ms.`,
                      })
                    : Effect.void,
                ),
                Effect.andThen(
                  Effect.fail(
                    new Error(
                      `Subagent "${params.description}" timed out after ${timeout}ms without completing. The child session was cancelled.`,
                    ),
                  ),
                ),
              ),
          }),
        )
      })

      const resumeWhenIdle: (input: { userID: MessageID; state: "completed" | "error" }) => Effect.Effect<void> =
        Effect.fn("TaskTool.resumeWhenIdle")(function* (input: { userID: MessageID; state: "completed" | "error" }) {
          const latest = yield* sessions
            .findMessage(ctx.sessionID, (item) => item.info.role === "user")
            .pipe(Effect.orDie)
          if (Option.isNone(latest)) return
          if (latest.value.info.id !== input.userID) return
          if ((yield* status.get(ctx.sessionID)).type !== "idle") {
            yield* Effect.sleep("300 millis")
            return yield* resumeWhenIdle(input)
          }
          yield* bus.publish(TuiEvent.ToastShow, {
            title: input.state === "completed" ? "Background task complete" : "Background task failed",
            message:
              input.state === "completed"
                ? `Background task "${params.description}" finished. Resuming the main thread.`
                : `Background task "${params.description}" failed. Resuming the main thread.`,
            variant: input.state === "completed" ? "success" : "error",
            duration: 5000,
          })
          yield* ops
            .loop({ sessionID: ctx.sessionID })
            .pipe(Effect.ignore, Effect.forkIn(scope, { startImmediately: true }))
        })

      const continueIfIdle = Effect.fn("TaskTool.continueIfIdle")(function* (input: {
        userID: MessageID
        state: "completed" | "error"
      }) {
        yield* resumeWhenIdle(input).pipe(Effect.ignore, Effect.forkIn(scope, { startImmediately: true }))
      })

      const inject = Effect.fn("TaskTool.injectBackgroundResult")(function* (
        state: "completed" | "error",
        text: string,
      ) {
        const currentParent = yield* sessions.get(ctx.sessionID)
        const message = yield* ops.prompt({
          sessionID: ctx.sessionID,
          noReply: true,
          agent: currentParent.agent ?? ctx.agent,
          parts: [
            {
              type: "text",
              synthetic: true,
              text: backgroundMessage({
                sessionID: nextSession.id,
                description: params.description,
                state,
                text,
              }),
            },
          ],
        })
        yield* continueIfIdle({ userID: message.info.id, state })
      })

      const existing = yield* background.get(nextSession.id)
      if (existing?.status === "running") {
        return yield* Effect.fail(
          new Error(`Task ${nextSession.id} is already running. Use task_status to check progress.`),
        )
      }

      if (runInBackground) {
        const info = yield* background.start({
          id: nextSession.id,
          type: id,
          title: params.description,
          metadata,
          cancel: cancelSubagent(),
          run: runTaskWithTimeout().pipe(
            Effect.tap((text) => inject("completed", text).pipe(Effect.ignore)),
            Effect.catchCause((cause) =>
              (Cause.hasInterruptsOnly(cause)
                ? registry
                  ? registry.close({ sessionID: nextSession.id, status: "cancelled", lastMessage: "Task was cancelled." })
                  : Effect.void
                : (registry
                    ? registry.close({
                        sessionID: nextSession.id,
                        status: "error",
                        lastMessage: errorText(Cause.squash(cause)),
                      })
                    : Effect.void
                  ).pipe(Effect.andThen(inject("error", errorText(Cause.squash(cause))).pipe(Effect.ignore)))
              ).pipe(Effect.asVoid, Effect.andThen(Effect.failCause(cause))),
            ),
          ),
        })

        return {
          title: params.description,
          metadata: {
            ...metadata,
            jobId: info.id,
          },
          output: backgroundOutput(nextSession.id),
        }
      }

      const cancel = ops.cancel(nextSession.id)

      function onAbort() {
        runCancel.fork(cancel)
      }

      return yield* Effect.acquireUseRelease(
        Effect.sync(() => {
          ctx.abort.addEventListener("abort", onAbort)
        }),
        () =>
          Effect.gen(function* () {
            const text = yield* runTaskWithTimeout()
            return {
              title: params.description,
              metadata,
              output: output(nextSession.id, text),
            }
          }),
        (_, exit) =>
          Effect.gen(function* () {
            if (Exit.hasInterrupts(exit)) {
              if (registry)
                yield* registry.close({
                  sessionID: nextSession.id,
                  status: "cancelled",
                  lastMessage: "Task was cancelled.",
                })
              yield* cancel
            }
          }).pipe(
            Effect.ensuring(
              Effect.sync(() => {
                ctx.abort.removeEventListener("abort", onAbort)
              }),
            ),
          ),
      )
    })

    return {
      description: DESCRIPTION,
      parameters: Parameters,
      jsonSchema: flags.experimentalBackgroundSubagents ? undefined : ToolJsonSchema.fromSchema(BaseParameters),
      execute: (params: Schema.Schema.Type<typeof Parameters>, ctx: Tool.Context) =>
        run(params, ctx).pipe(Effect.orDie),
    }
  }),
)
