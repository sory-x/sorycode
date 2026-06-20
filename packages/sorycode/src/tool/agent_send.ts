import * as Tool from "./tool"
import { TaskTool } from "./task"
import { BackgroundJob } from "@/background/job"
import { SessionID } from "@/session/schema"
import { Effect, Schema } from "effect"

const Parameters = Schema.Struct({
  description: Schema.String.annotate({
    description: "A short (3-5 words) task label shown in task output and background status lists.",
  }),
  prompt: Schema.String.annotate({
    description:
      "Detailed instructions for the background agent. Include scope, expected final response, and verification expectations.",
  }),
  subagent_type: Schema.optional(Schema.String).annotate({
    description:
      "The subagent type to start. Required for a new background agent; optional for followup when the prior task recorded it.",
  }),
  agent_id: Schema.optional(SessionID).annotate({
    description: "Existing agent_id/task_id to resume for followup work.",
  }),
})

type Metadata = {
  agent_id?: SessionID
  task_id?: SessionID
  subagent_type?: string
  background: true
}

export const AgentSendTool = Tool.define(
  "agent_send",
  Effect.gen(function* () {
    const task = yield* TaskTool
    const taskDef = yield* Tool.init(task)
    const jobs = yield* BackgroundJob.Service

    const resolveSubagentType = Effect.fn("AgentSendTool.resolveSubagentType")(function* (
      params: Schema.Schema.Type<typeof Parameters>,
    ) {
      if (params.subagent_type) return params.subagent_type
      if (!params.agent_id) return yield* Effect.die(new Error("agent_send requires subagent_type for a new agent"))
      const job = yield* jobs.get(params.agent_id)
      if (typeof job?.metadata?.subagent_type === "string") return job.metadata.subagent_type
      return yield* Effect.die(
        new Error("agent_send followup requires subagent_type because this agent_id has no recorded subagent_type"),
      )
    })

    return {
      description:
        "Start a background subagent or send a followup to an existing background agent. Returns an agent_id/task_id that agent_wait, agent_list, and agent_close can use.",
      parameters: Parameters,
      execute: (params: Schema.Schema.Type<typeof Parameters>, ctx: Tool.Context) =>
        Effect.gen(function* () {
          const subagentType = yield* resolveSubagentType(params)
          const result = yield* taskDef.execute(
            {
              description: params.description,
              prompt: params.prompt,
              subagent_type: subagentType,
              task_id: params.agent_id,
              background: true,
            },
            ctx,
          )
          return {
            ...result,
            title: result.title || "Agent send",
            metadata: {
              ...result.metadata,
              agent_id: (result.metadata.sessionId as SessionID | undefined) ?? params.agent_id,
              task_id: (result.metadata.sessionId as SessionID | undefined) ?? params.agent_id,
              subagent_type:
                typeof result.metadata.subagent_type === "string" ? result.metadata.subagent_type : subagentType,
              background: true,
            },
          } satisfies Tool.ExecuteResult<Metadata>
        }),
    }
  }),
)
