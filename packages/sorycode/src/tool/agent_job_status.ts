import { AgentJob } from "@/agent/job"
import { Effect, Schema } from "effect"
import * as Tool from "./tool"
import DESCRIPTION from "./agent_job_status.txt"

const LONG_RUNNING_MS = 5 * 60_000

const Parameters = Schema.Struct({
  agent_job_id: Schema.optional(Schema.String).annotate({
    description: "The agent_job_id returned by agent_job_start. Omit to list known agent jobs.",
  }),
})

type Metadata = {
  count?: number
  agent_job_id?: string
  state?: AgentJob.JobStatus | "not_found"
  total?: number
  running?: number
  completed?: number
  error?: number
  long_running?: number
}

function firstLine(text: string | undefined) {
  return text?.split("\n").at(0) ?? ""
}

function itemDuration(item: AgentJob.Item) {
  return (item.completed_at ?? Date.now()) - (item.started_at ?? Date.now())
}

function itemInactiveDuration(item: AgentJob.Item) {
  return (item.completed_at ?? Date.now()) - (item.last_activity_at ?? item.started_at ?? Date.now())
}

function isLongRunning(item: AgentJob.Item) {
  return item.status === "running" && item.started_at !== undefined && itemDuration(item) >= LONG_RUNNING_MS
}

function longRunningItems(job: AgentJob.Info) {
  return job.items.filter(isLongRunning)
}

function formatItem(item: AgentJob.Item) {
  return [
    `${item.index + 1}. state: ${item.status}`,
    item.session_id ? `   task_id: ${item.session_id}` : "",
    item.started_at ? `   started_at: ${item.started_at}` : "",
    item.status === "running" && item.started_at ? `   elapsed_ms: ${itemDuration(item)}` : "",
    item.status === "running" && item.started_at ? `   inactive_ms: ${itemInactiveDuration(item)}` : "",
    item.last_activity_at ? `   last_activity_at: ${item.last_activity_at}` : "",
    isLongRunning(item)
      ? "   warning: long_running; inspect the task_id, wait with a bounded timeout, or stop the task if it is no longer useful"
      : "",
    item.completed_at ? `   completed_at: ${item.completed_at}` : "",
    item.error ? `   error: ${firstLine(item.error)}` : "",
    item.output ? `   result: ${firstLine(item.output)}` : "",
  ]
    .filter(Boolean)
    .join("\n")
}

function formatList(jobs: AgentJob.Info[]) {
  if (!jobs.length) return ["agent_jobs: 0", "", "No agent jobs are known in this process."].join("\n")
  return [
    `agent_jobs: ${jobs.length}`,
    "",
    ...jobs.map((job) =>
      [
        `- agent_job_id: ${job.id}`,
        `  state: ${job.status}`,
        `  subagent_type: ${job.subagent_type}`,
        `  total: ${job.total}`,
        `  running: ${job.running}`,
        `  completed: ${job.completed}`,
        `  error: ${job.error}`,
        `  long_running: ${longRunningItems(job).length}`,
      ].join("\n"),
    ),
  ].join("\n")
}

function format(job: AgentJob.Info) {
  return [
    `agent_job_id: ${job.id}`,
    `state: ${job.status}`,
    `subagent_type: ${job.subagent_type}`,
    `max_concurrency: ${job.max_concurrency}`,
    `total: ${job.total}`,
    `running: ${job.running}`,
    `completed: ${job.completed}`,
    `error: ${job.error}`,
    `long_running: ${longRunningItems(job).length}`,
    "",
    "<agent_job_items>",
    ...job.items.map(formatItem),
    "</agent_job_items>",
  ].join("\n")
}

export const AgentJobStatusTool = Tool.define(
  "agent_job_status",
  Effect.gen(function* () {
    const jobs = yield* AgentJob.Service

    const execute: (
      params: Schema.Schema.Type<typeof Parameters>,
      ctx: Tool.Context,
    ) => Effect.Effect<Tool.ExecuteResult<Metadata>> = Effect.fn("AgentJobStatusTool.execute")(function* (
      params,
      _ctx,
    ) {
      if (!params.agent_job_id) {
        const list = yield* jobs.list()
        return {
          title: "Agent jobs",
          metadata: { count: list.length, long_running: list.flatMap(longRunningItems).length },
          output: formatList(list),
        }
      }

      const job = yield* jobs.get(params.agent_job_id)
      if (!job) {
        return {
          title: "Agent job status",
          metadata: {
            agent_job_id: params.agent_job_id,
            state: "not_found",
          },
          output: [`agent_job_id: ${params.agent_job_id}`, "state: not_found", "", "Agent job not found."].join("\n"),
        }
      }

      return {
        title: "Agent job status",
        metadata: {
          agent_job_id: job.id,
          state: job.status,
          total: job.total,
          running: job.running,
          completed: job.completed,
          error: job.error,
          long_running: longRunningItems(job).length,
        },
        output: format(job),
      }
    })

    return {
      description: DESCRIPTION,
      parameters: Parameters,
      execute,
    }
  }),
)
