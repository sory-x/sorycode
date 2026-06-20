import { AgentJob } from "@/agent/job"
import { delegationPermissionPatterns, normalizeDelegation } from "@/agent/delegation"
import { MessageV2 } from "@/session/message-v2"
import { PositiveInt } from "@sorycode-ai/core/schema"
import { Effect, Schema } from "effect"
import * as Tool from "./tool"
import DESCRIPTION from "./agent_job_start.txt"

const DEFAULT_MAX_CONCURRENCY = 2

export const Parameters = Schema.Struct({
  items: Schema.Array(Schema.Unknown).annotate({
    description: "JSON array of items. Each item is passed independently to the prompt template.",
  }),
  prompt_template: Schema.String.annotate({
    description:
      "Prompt template for each item. Supports {{item}}, {{item.field}}, {{index}}, and {{total}} placeholders.",
  }),
  max_concurrency: Schema.optional(PositiveInt).annotate({
    description:
      "Maximum number of independent workers to run at once. Defaults to 2. Do not increase this just to create a default planner/designer/reviewer group.",
  }),
  subagent_type: Schema.String.annotate({
    description:
      "The native or temporary subagent role to use for every independent item. Choose or create a role that exactly matches the batch mission.",
  }),
  subagent_prompt: Schema.optional(Schema.String).annotate({
    description:
      "Optional full system prompt for a temporary mission-specific batch subagent. Use this when no native subagent exactly matches the job. Generic native roles are auto-specialized even when this prompt is provided. Include mission, scope, allowed tools, output format, and success criteria.",
  }),
  subagent_description: Schema.optional(Schema.String).annotate({
    description: "Optional description for the temporary batch subagent created with subagent_prompt.",
  }),
  base_subagent_type: Schema.optional(Schema.String).annotate({
    description:
      "Existing subagent whose permissions/model/settings should be inherited by a temporary batch subagent. Defaults to general.",
  }),
})

type Metadata = {
  agent_job_id: string
  state: AgentJob.JobStatus
  total: number
  running: number
  completed: number
  error: number
  subagent_type: string
  max_concurrency: number
}

function output(job: AgentJob.Info) {
  return [
    `agent_job_id: ${job.id}`,
    `state: ${job.status}`,
    `subagent_type: ${job.subagent_type}`,
    `total: ${job.total}`,
    `running: ${job.running}`,
    `completed: ${job.completed}`,
    `error: ${job.error}`,
    "",
    "<agent_job_result>",
    "Agent job started. Call agent_job_status with this agent_job_id to inspect progress and results.",
    "</agent_job_result>",
  ].join("\n")
}

export const AgentJobStartTool = Tool.define(
  "agent_job_start",
  Effect.gen(function* () {
    const jobs = yield* AgentJob.Service

    const execute: (
      params: Schema.Schema.Type<typeof Parameters>,
      ctx: Tool.Context,
    ) => Effect.Effect<Tool.ExecuteResult<Metadata>> = Effect.fn("AgentJobStartTool.execute")(function* (params, ctx) {
      if (!params.items.length) return yield* Effect.die(new Error("agent_job_start requires at least one item"))
      const delegation = normalizeDelegation({
        subagentType: params.subagent_type,
        description: params.subagent_description ?? "",
        prompt: params.prompt_template,
        subagentPrompt: params.subagent_prompt,
        subagentDescription: params.subagent_description,
        baseSubagentType: params.base_subagent_type,
      })
      yield* ctx.ask({
        permission: "task",
        patterns: delegationPermissionPatterns(params.subagent_type, delegation.subagentType),
        always: ["*"],
        metadata: {
          subagent_type: delegation.subagentType,
          requested_subagent_type: params.subagent_type,
          items: params.items.length,
          max_concurrency: params.max_concurrency ?? DEFAULT_MAX_CONCURRENCY,
        },
      })

      const ops = ctx.extra?.promptOps as AgentJob.PromptOps | undefined
      if (!ops) return yield* Effect.die(new Error("agent_job_start requires promptOps in ctx.extra"))

      const msg = yield* MessageV2.get({ sessionID: ctx.sessionID, messageID: ctx.messageID }).pipe(Effect.orDie)
      if (msg.info.role !== "assistant") return yield* Effect.die(new Error("Not an assistant message"))

      const job = yield* jobs.start({
        items: params.items,
        prompt_template: params.prompt_template,
        max_concurrency: params.max_concurrency ?? DEFAULT_MAX_CONCURRENCY,
        subagent_type: delegation.subagentType,
        subagent_prompt: delegation.subagentPrompt,
        subagent_description: delegation.subagentDescription,
        base_subagent_type: delegation.baseSubagentType,
        parent_session_id: ctx.sessionID,
        parent_agent: ctx.agent,
        model: {
          modelID: msg.info.modelID,
          providerID: msg.info.providerID,
        },
        ops,
      })

      yield* ctx.metadata({
        title: `Agent job ${job.id}`,
        metadata: {
          agent_job_id: job.id,
          state: job.status,
          total: job.total,
          running: job.running,
          completed: job.completed,
          error: job.error,
          subagent_type: job.subagent_type,
          max_concurrency: job.max_concurrency,
        },
      })

      return {
        title: "Agent job started",
        metadata: {
          agent_job_id: job.id,
          state: job.status,
          total: job.total,
          running: job.running,
          completed: job.completed,
          error: job.error,
          subagent_type: job.subagent_type,
          max_concurrency: job.max_concurrency,
        },
        output: output(job),
      }
    })

    return {
      description: DESCRIPTION,
      parameters: Parameters,
      execute,
    }
  }),
)
