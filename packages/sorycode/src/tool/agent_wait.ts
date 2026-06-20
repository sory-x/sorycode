import * as Tool from "./tool"
import { formatAgentResult, jobText, type AgentToolState } from "./agent_common"
import { BackgroundJob } from "@/background/job"
import { SessionID } from "@/session/schema"
import { PositiveInt } from "@sorycode-ai/core/schema"
import { Effect, Schema } from "effect"

const DEFAULT_TIMEOUT = 60_000

const Parameters = Schema.Struct({
  agent_id: SessionID.annotate({
    description: "The agent_id/task_id returned by agent_send or task(background=true).",
  }),
  timeout_ms: Schema.optional(PositiveInt).annotate({
    description: "Maximum milliseconds to wait for completion (default: 60000).",
  }),
})

type Metadata = {
  agent_id: SessionID
  task_id: SessionID
  state: AgentToolState
  timed_out: boolean
}

export const AgentWaitTool = Tool.define(
  "agent_wait",
  Effect.gen(function* () {
    const jobs = yield* BackgroundJob.Service

    return {
      description: "Wait for a background agent to finish and return its final output, error, or timeout state.",
      parameters: Parameters,
      execute: (params: Schema.Schema.Type<typeof Parameters>) =>
        Effect.gen(function* () {
          const waited = yield* jobs.wait({ id: params.agent_id, timeout: params.timeout_ms ?? DEFAULT_TIMEOUT })
          const state = waited.info?.status ?? "not_found"
          return {
            title: "Agent wait",
            metadata: {
              agent_id: params.agent_id,
              task_id: params.agent_id,
              state,
              timed_out: waited.timedOut,
            },
            output: formatAgentResult({
              agentID: params.agent_id,
              state,
              text: waited.info
                ? waited.timedOut
                  ? `Timed out after ${params.timeout_ms ?? DEFAULT_TIMEOUT}ms while waiting for agent completion.`
                  : jobText(waited.info)
                : `Agent not found: ${params.agent_id}`,
            }),
          } satisfies Tool.ExecuteResult<Metadata>
        }),
    }
  }),
)
