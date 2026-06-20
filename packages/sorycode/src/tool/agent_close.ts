import * as Tool from "./tool"
import { formatAgentResult, jobText, type AgentToolState } from "./agent_common"
import { BackgroundJob } from "@/background/job"
import { SessionID } from "@/session/schema"
import { Effect, Schema } from "effect"

const Parameters = Schema.Struct({
  agent_id: SessionID.annotate({
    description: "The agent_id/task_id returned by agent_send or task(background=true).",
  }),
})

type Metadata = {
  agent_id: SessionID
  task_id: SessionID
  state: AgentToolState
  closed: boolean
}

export const AgentCloseTool = Tool.define(
  "agent_close",
  Effect.gen(function* () {
    const jobs = yield* BackgroundJob.Service

    return {
      description: "Close a background agent by cancelling it if it is still running.",
      parameters: Parameters,
      execute: (params: Schema.Schema.Type<typeof Parameters>) =>
        Effect.gen(function* () {
          const closed = yield* jobs.cancel(params.agent_id)
          const state = closed?.status ?? "not_found"
          return {
            title: "Agent close",
            metadata: {
              agent_id: params.agent_id,
              task_id: params.agent_id,
              state,
              closed: state === "cancelled",
            },
            output: formatAgentResult({
              agentID: params.agent_id,
              state,
              text: closed ? jobText(closed) : `Agent not found: ${params.agent_id}`,
            }),
          } satisfies Tool.ExecuteResult<Metadata>
        }),
    }
  }),
)
