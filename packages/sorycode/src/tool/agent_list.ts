import * as Tool from "./tool"
import { AGENT_JOB_TYPE, formatAgentJob } from "./agent_common"
import { Agent } from "@/agent/agent"
import { BackgroundJob } from "@/background/job"
import { Permission } from "@/permission"
import { Effect, Schema } from "effect"

const Parameters = Schema.Struct({
  include_completed: Schema.optional(Schema.Boolean).annotate({
    description: "When true, include completed, errored, and closed background agents in the task list.",
  }),
})

type Metadata = {
  agents: number
  tasks: number
  running: number
  completed: number
  error: number
  cancelled: number
}

function formatAvailable(agents: Agent.Info[]) {
  if (!agents.length) return "No subagent types are available."
  return agents
    .map((agent) => `- ${agent.name}: ${agent.description ?? "No description."}`)
    .join("\n")
}

function formatJobs(jobs: BackgroundJob.Info[]) {
  if (!jobs.length) return "No background agents are known in this process."
  return jobs.map(formatAgentJob).join("\n")
}

export const AgentListTool = Tool.define(
  "agent_list",
  Effect.gen(function* () {
    const agents = yield* Agent.Service
    const jobs = yield* BackgroundJob.Service

    return {
      description:
        "List available subagent types and background agents started through agent_send or task(background=true).",
      parameters: Parameters,
      execute: (params: Schema.Schema.Type<typeof Parameters>, ctx: Tool.Context) =>
        Effect.gen(function* () {
          const current = yield* agents.get(ctx.agent)
          const available = (yield* agents.list())
            .filter((agent) => agent.mode !== "primary")
            .filter((agent) => Permission.evaluate("task", agent.name, current.permission).action !== "deny")
            .toSorted((a, b) => a.name.localeCompare(b.name))
          const list = (yield* jobs.list())
            .filter((job) => job.type === AGENT_JOB_TYPE)
            .filter((job) => params.include_completed === true || job.status === "running")

          return {
            title: "Agent list",
            metadata: {
              agents: available.length,
              tasks: list.length,
              running: list.filter((job) => job.status === "running").length,
              completed: list.filter((job) => job.status === "completed").length,
              error: list.filter((job) => job.status === "error").length,
              cancelled: list.filter((job) => job.status === "cancelled").length,
            },
            output: [
              "Available subagent types:",
              formatAvailable(available),
              "",
              `Background agents: ${list.length}`,
              formatJobs(list),
            ].join("\n"),
          } satisfies Tool.ExecuteResult<Metadata>
        }),
    }
  }),
)
