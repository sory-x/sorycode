import * as Tool from "./tool"
import DESCRIPTION from "./task_status.txt"
import { BackgroundJob } from "@/background/job"
import { Session } from "@/session/session"
import { MessageV2 } from "@/session/message-v2"
import { SessionID } from "@/session/schema"
import { SessionStatus } from "@/session/status"
import { PositiveInt } from "@sorycode-ai/core/schema"
import { RuntimeFlags } from "@/effect/runtime-flags"
import { Effect, Option, Schema } from "effect"

const DEFAULT_TIMEOUT = 60_000
const POLL_MS = 300
const LONG_RUNNING_MS = 5 * 60_000

const Parameters = Schema.Struct({
  task_id: Schema.optional(SessionID).annotate({
    description: "The task_id returned by the task tool. Omit to list known background tasks.",
  }),
  wait: Schema.optional(Schema.Boolean).annotate({
    description: "When true, wait until the task reaches a terminal state or timeout",
  }),
  cancel: Schema.optional(Schema.Boolean).annotate({
    description: "When true, cancel the running background task for task_id and return its final state",
  }),
  stop: Schema.optional(Schema.Boolean).annotate({
    description: "Alias for cancel=true. Stops the running background task for task_id.",
  }),
  close: Schema.optional(Schema.Boolean).annotate({
    description: "Alias for cancel=true. Closes the running background task for task_id when possible.",
  }),
  timeout_ms: Schema.optional(PositiveInt).annotate({
    description: "Maximum milliseconds to wait when wait=true (default: 60000)",
  }),
})

type State = BackgroundJob.Status
type InspectResult = { state: State; text: string }
type TaskStatusMetadata = {
  count?: number
  running?: number
  completed?: number
  error?: number
  cancelled?: number | boolean
  long_running?: number | boolean
  stopped?: boolean
  closed?: boolean
  task_id?: SessionID
  state?: State
  timed_out?: boolean
  elapsed_ms?: number
  inactive_ms?: number
}

function jobText(job: BackgroundJob.Info) {
  return (
    job.output ??
    job.error ??
    (job.status === "running"
      ? ["Task is still running.", `elapsed_ms: ${jobDuration(job)}`, `inactive_ms: ${jobInactiveDuration(job)}`, longRunningWarning(job)]
          .filter(Boolean)
          .join("\n")
      : job.status === "cancelled"
        ? "Task was cancelled."
        : "")
  )
}

function jobDuration(job: BackgroundJob.Info) {
  return (job.completed_at ?? Date.now()) - job.started_at
}

function jobInactiveDuration(job: BackgroundJob.Info) {
  return (job.completed_at ?? Date.now()) - job.last_activity_at
}

function isLongRunning(job: BackgroundJob.Info) {
  return job.status === "running" && jobInactiveDuration(job) >= LONG_RUNNING_MS
}

function longRunningWarning(job: BackgroundJob.Info) {
  if (!isLongRunning(job)) return ""
  return [
    `warning: long_running after ${jobInactiveDuration(job)}ms without activity`,
    "hint: poll task_status with wait=true and a bounded timeout, send a targeted follow-up to the task_id, or stop=true if it is no longer useful.",
  ].join("\n")
}

function formatList(jobs: BackgroundJob.Info[]) {
  if (!jobs.length) {
    return ["tasks: 0", "", "<task_result>", "No background tasks are known in this process.", "</task_result>"].join(
      "\n",
    )
  }
  const running = jobs.filter((job) => job.status === "running").length
  const completed = jobs.filter((job) => job.status === "completed").length
  const error = jobs.filter((job) => job.status === "error").length
  const cancelled = jobs.filter((job) => job.status === "cancelled").length
  const longRunning = jobs.filter(isLongRunning).length
  return [
    `tasks: ${jobs.length}`,
    `running: ${running}`,
    `completed: ${completed}`,
    `error: ${error}`,
    `cancelled: ${cancelled}`,
    `long_running: ${longRunning}`,
    "note: SoryCode injects completed background task results automatically; use a task_id only for targeted wait/follow-up/stop.",
    "",
    ...jobs.map((job, index) =>
      [
        `${index + 1}. task_id: ${job.id}`,
        `   state: ${job.status}`,
        job.title ? `   title: ${job.title}` : "",
        job.metadata?.parentSessionId ? `   parent_session_id: ${job.metadata.parentSessionId}` : "",
        `   ${job.completed_at ? "duration_ms" : "elapsed_ms"}: ${jobDuration(job)}`,
        `   ${job.completed_at ? "final_inactive_ms" : "inactive_ms"}: ${jobInactiveDuration(job)}`,
        `   last_activity_at: ${job.last_activity_at}`,
        isLongRunning(job) ? `   warning: long_running; inspect with task_status task_id=${job.id}` : "",
        job.status === "running" ? "" : `   result: ${jobText(job).split("\n").at(0) ?? ""}`,
      ]
        .filter(Boolean)
        .join("\n"),
    ),
  ].join("\n")
}

function format(input: { taskID: SessionID; state: State; text: string }) {
  const tag = input.state === "completed" || input.state === "running" ? "task_result" : "task_error"
  return [`task_id: ${input.taskID}`, `state: ${input.state}`, "", `<${tag}>`, input.text, `</${tag}>`].join("\n")
}

function errorText(error: NonNullable<MessageV2.Assistant["error"]>) {
  const data = Reflect.get(error, "data")
  const message = data && typeof data === "object" ? Reflect.get(data, "message") : undefined
  if (typeof message === "string" && message) return message
  return error.name
}

function inspectMessage(message: MessageV2.WithParts): InspectResult | undefined {
  if (message.info.role !== "assistant") return
  const text = message.parts.findLast((part) => part.type === "text")?.text ?? ""
  if (message.info.error) return { state: "error", text: text || errorText(message.info.error) }
  if (message.info.finish && !["tool-calls", "unknown"].includes(message.info.finish))
    return { state: "completed", text }
  return { state: "running", text: text || "Task is still running." }
}

export const TaskStatusTool = Tool.define(
  "task_status",
  Effect.gen(function* () {
    const jobs = yield* BackgroundJob.Service
    const sessions = yield* Session.Service
    const status = yield* SessionStatus.Service
    const flags = yield* RuntimeFlags.Service

    const inspect: (taskID: SessionID) => Effect.Effect<InspectResult> = Effect.fn("TaskStatusTool.inspect")(function* (
      taskID: SessionID,
    ) {
      const job = yield* jobs.get(taskID)
      if (job) {
        return {
          state: job.status,
          text:
            job.output ??
            job.error ??
            (job.status === "running"
              ? "Task is still running."
              : job.status === "cancelled"
                ? "Task was cancelled."
                : ""),
        }
      }

      const current = yield* status.get(taskID)
      if (current.type === "busy" || current.type === "retry") {
        return {
          state: "running",
          text: current.type === "retry" ? `Task is retrying: ${current.message}` : "Task is still running.",
        }
      }

      const latestAssistant = yield* sessions
        .findMessage(taskID, (item) => item.info.role === "assistant")
        .pipe(Effect.orDie)
      if (Option.isSome(latestAssistant)) {
        const latest = inspectMessage(latestAssistant.value)
        if (!latest) return { state: "error", text: "Task is not running in this process." }
        if (latest.state === "running")
          return { state: "error", text: "Task is not running in this process and has no final output." }
        return latest
      }
      return { state: "error", text: "Task is not running in this process and has not produced output." }
    })

    const waitForTerminal: (
      taskID: SessionID,
      timeout: number,
    ) => Effect.Effect<{ result: InspectResult; timedOut: boolean }> = Effect.fn("TaskStatusTool.waitForTerminal")(
      function* (taskID: SessionID, timeout: number) {
        const result = yield* inspect(taskID)
        if (result.state !== "running") return { result, timedOut: false }
        if (timeout <= 0) return { result, timedOut: true }
        const sleep = Math.min(POLL_MS, timeout)
        yield* Effect.sleep(`${sleep} millis`)
        return yield* waitForTerminal(taskID, timeout - sleep)
      },
    )

    const run: (
      params: Schema.Schema.Type<typeof Parameters>,
      ctx: Tool.Context,
    ) => Effect.Effect<Tool.ExecuteResult<TaskStatusMetadata>, Error> = Effect.fn("TaskStatusTool.execute")(function* (
      params: Schema.Schema.Type<typeof Parameters>,
      _ctx: Tool.Context,
    ) {
      if (!flags.experimentalBackgroundSubagents) {
        return yield* Effect.fail(new Error("task_status requires background subagents to be enabled"))
      }
      const shouldCancel = params.cancel === true || params.stop === true || params.close === true

      if (!params.task_id) {
        if (shouldCancel) {
          return yield* Effect.fail(new Error("task_status cancel/stop/close requires task_id"))
        }
        const list = (yield* jobs.list()).filter((job) => job.type === "task")
        return {
          title: "Task status",
          metadata: {
            count: list.length,
            running: list.filter((job) => job.status === "running").length,
            completed: list.filter((job) => job.status === "completed").length,
            error: list.filter((job) => job.status === "error").length,
            cancelled: list.filter((job) => job.status === "cancelled").length,
            long_running: list.filter(isLongRunning).length,
          },
          output: formatList(list),
        } satisfies Tool.ExecuteResult<TaskStatusMetadata>
      }

      if (shouldCancel) {
        const cancelled = yield* jobs.cancel(params.task_id)
        const result = cancelled ? { state: cancelled.status, text: jobText(cancelled) } : yield* inspect(params.task_id)
        return {
          title: "Task status",
          metadata: {
            task_id: params.task_id,
            state: result.state,
            timed_out: false,
            cancelled: result.state === "cancelled",
            stopped: params.stop === true && result.state === "cancelled",
            closed: params.close === true && result.state === "cancelled",
          },
          output: format({
            taskID: params.task_id,
            state: result.state,
            text: result.text,
          }),
        } satisfies Tool.ExecuteResult<TaskStatusMetadata>
      }

      const session = yield* sessions.get(params.task_id).pipe(Effect.catchCause(() => Effect.succeed(undefined)))
      if (!session) {
        return {
          title: "Task status",
          metadata: {
            task_id: params.task_id,
            state: "error" as const,
            timed_out: false,
          },
          output: format({
            taskID: params.task_id,
            state: "error",
            text: `Task not found: ${params.task_id}`,
          }),
        } satisfies Tool.ExecuteResult<TaskStatusMetadata>
      }

      const waited =
        params.wait === true
          ? yield* jobs.wait({ id: params.task_id, timeout: params.timeout_ms ?? DEFAULT_TIMEOUT })
          : { info: yield* jobs.get(params.task_id), timedOut: false }
      const inspected = waited.info
        ? {
            result: {
              state: waited.info.status,
              text: jobText(waited.info),
            },
            timedOut: waited.timedOut,
          }
        : params.wait === true
          ? yield* waitForTerminal(params.task_id, params.timeout_ms ?? DEFAULT_TIMEOUT)
          : { result: yield* inspect(params.task_id), timedOut: false }
      const text = inspected.timedOut
        ? `Timed out after ${params.timeout_ms ?? DEFAULT_TIMEOUT}ms while waiting for task completion.`
        : inspected.result.text

      return {
        title: "Task status",
        metadata: {
          task_id: params.task_id,
          state: inspected.result.state,
          timed_out: inspected.timedOut,
          ...(waited.info
            ? {
                elapsed_ms: jobDuration(waited.info),
                inactive_ms: jobInactiveDuration(waited.info),
                long_running: isLongRunning(waited.info),
              }
            : {}),
        },
        output: format({
          taskID: params.task_id,
          state: inspected.result.state,
          text,
        }),
      } satisfies Tool.ExecuteResult<TaskStatusMetadata>
    })

    return {
      description: DESCRIPTION,
      parameters: Parameters,
      execute: (params: Schema.Schema.Type<typeof Parameters>, ctx: Tool.Context) =>
        run(params, ctx).pipe(Effect.orDie),
    }
  }),
)
