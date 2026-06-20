import { BackgroundJob } from "@/background/job"

export const AGENT_JOB_TYPE = "task"
export type AgentToolState = BackgroundJob.Status | "not_found"

export function jobText(job: BackgroundJob.Info) {
  return (
    job.output ??
    job.error ??
    (job.status === "running" ? "Agent is still running." : job.status === "cancelled" ? "Agent was closed." : "")
  )
}

export function jobDuration(job: BackgroundJob.Info) {
  return (job.completed_at ?? Date.now()) - job.started_at
}

export function jobInactiveDuration(job: BackgroundJob.Info) {
  return (job.completed_at ?? Date.now()) - job.last_activity_at
}

export function formatAgentJob(job: BackgroundJob.Info, index?: number) {
  return [
    index === undefined ? `agent_id: ${job.id}` : `${index + 1}. agent_id: ${job.id}`,
    `   task_id: ${job.id}`,
    `   state: ${job.status}`,
    job.title ? `   title: ${job.title}` : "",
    typeof job.metadata?.subagent_type === "string" ? `   subagent_type: ${job.metadata.subagent_type}` : "",
    job.metadata?.parentSessionId ? `   parent_session_id: ${job.metadata.parentSessionId}` : "",
    `   ${job.completed_at ? "duration_ms" : "elapsed_ms"}: ${jobDuration(job)}`,
    `   ${job.completed_at ? "final_inactive_ms" : "inactive_ms"}: ${jobInactiveDuration(job)}`,
    `   last_activity_at: ${job.last_activity_at}`,
    job.status === "running" ? "" : `   result: ${jobText(job).split("\n").at(0) ?? ""}`,
  ]
    .filter(Boolean)
    .join("\n")
}

export function formatAgentResult(input: { agentID: string; state: AgentToolState; text: string }) {
  const tag = input.state === "completed" || input.state === "running" ? "agent_result" : "agent_error"
  return [
    `agent_id: ${input.agentID}`,
    `task_id: ${input.agentID}`,
    `state: ${input.state}`,
    "",
    `<${tag}>`,
    input.text,
    `</${tag}>`,
  ].join("\n")
}
