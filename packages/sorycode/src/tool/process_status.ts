import * as Tool from "./tool"
import DESCRIPTION from "./process_status.txt"
import { BackgroundJob } from "@/background/job"
import { Pty } from "@/pty"
import { PtyID } from "@/pty/schema"
import { Effect, Schema } from "effect"

const LONG_RUNNING_MS = 5 * 60_000

const Parameters = Schema.Struct({
  action: Schema.optional(Schema.Literals(["list", "stop"])).annotate({
    description: "Use list to inspect processes, or stop to cancel/remove a managed process.",
  }),
  kind: Schema.optional(Schema.Literals(["all", "pty", "task"])).annotate({
    description: "Limit the operation to terminal PTYs, background tasks, or both.",
  }),
  id: Schema.optional(Schema.String).annotate({
    description: "Specific process id to stop or inspect. PTY ids start with pty; background task ids are task_id values.",
  }),
  background_only: Schema.optional(Schema.Boolean).annotate({
    description: "When true, only include PTY sessions marked as background.",
  }),
})

type Metadata = {
  action: Schema.Schema.Type<typeof Parameters>["action"] extends infer Action ? NonNullable<Action> : never
  kind: "all" | "pty" | "task"
  pty_count: number
  task_count: number
  stopped: number
}

function line(value: string | false | undefined) {
  return value ? [value] : []
}

function taskInactiveDuration(item: BackgroundJob.Info) {
  return (item.completed_at ?? Date.now()) - item.last_activity_at
}

function isLongRunningTask(item: BackgroundJob.Info) {
  return item.status === "running" && taskInactiveDuration(item) >= LONG_RUNNING_MS
}

function formatPty(item: Pty.Info) {
  return [
    `- pty_id: ${item.id}`,
    `  status: ${item.status}`,
    `  title: ${item.title}`,
    `  pid: ${item.pid}`,
    `  cwd: ${item.cwd}`,
    `  command: ${[item.command, ...item.args].join(" ")}`,
    ...line(item.background ? "  background: true" : undefined),
  ].join("\n")
}

function formatTaskSummary(tasks: BackgroundJob.Info[]) {
  if (!tasks.length) return "No background tasks."
  const running = tasks.filter((item) => item.status === "running")
  const completed = tasks.filter((item) => item.status === "completed")
  const error = tasks.filter((item) => item.status === "error")
  const cancelled = tasks.filter((item) => item.status === "cancelled")
  const longRunning = tasks.filter(isLongRunningTask)
  return [
    `background_tasks: ${tasks.length}`,
    `running: ${running.length}`,
    `completed: ${completed.length}`,
    `error: ${error.length}`,
    `cancelled: ${cancelled.length}`,
    `long_running: ${longRunning.length}`,
    running.length ? `next_task_id: ${running[0]!.id}` : "",
    running.length
      ? "note: SoryCode receives background task completion automatically. Do not poll process_status; use task_status with that task_id only for an explicit targeted wait or stop."
      : "",
  ]
    .filter(Boolean)
    .join("\n")
}

function formatList(input: { ptys: Pty.Info[]; tasks: BackgroundJob.Info[] }) {
  const runningTasks = input.tasks.filter((item) => item.status === "running")
  return [
    `pty: ${input.ptys.length}`,
    input.ptys.length ? input.ptys.map(formatPty).join("\n") : "No PTY sessions.",
    "",
    `tasks: ${input.tasks.length}`,
    formatTaskSummary(input.tasks),
    runningTasks.length
      ? [
          "",
          "hint: process_status is a broad inventory, not an agent watcher.",
          `hint: SoryCode will report completion automatically; use task_status(task_id="${runningTasks[0]!.id}", wait=true, timeout_ms=60000) only when you intentionally need to wait for that exact task.`,
        ].join("\n")
      : "",
  ].join("\n")
}

export const ProcessStatusTool = Tool.define(
  "process_status",
  Effect.gen(function* () {
    const pty = yield* Pty.Service
    const jobs = yield* BackgroundJob.Service

    const listPtys = Effect.fn("ProcessStatusTool.listPtys")(function* (backgroundOnly: boolean) {
      return (yield* pty.list()).filter((item) => !backgroundOnly || item.background === true)
    })

    const listTasks = Effect.fn("ProcessStatusTool.listTasks")(function* () {
      return (yield* jobs.list()).filter((item) => item.type === "task")
    })

    const execute: (
      params: Schema.Schema.Type<typeof Parameters>,
      ctx: Tool.Context,
    ) => Effect.Effect<Tool.ExecuteResult<Metadata>> = Effect.fn("ProcessStatusTool.execute")(function* (params, ctx) {
      const action = params.action ?? "list"
      const kind = params.kind ?? "all"
      const backgroundOnly = params.background_only === true
      const ptys = kind === "task" ? [] : yield* listPtys(backgroundOnly)
      const tasks = kind === "pty" ? [] : yield* listTasks()

      if (action === "list") {
        return {
          title: "Process status",
          metadata: {
            action,
            kind,
            pty_count: ptys.length,
            task_count: tasks.length,
            stopped: 0,
          },
          output: formatList({ ptys, tasks }),
        } satisfies Tool.ExecuteResult<Metadata>
      }

      yield* ctx.ask({
        permission: "process",
        patterns: [params.id ? `stop ${params.id}` : `stop ${kind}${backgroundOnly ? " background" : ""}`],
        always: [],
        metadata: { action, kind, id: params.id, background_only: backgroundOnly },
      })

      const stoppedPtys =
        kind === "task"
          ? []
          : params.id
            ? ptys.filter((item) => item.id === params.id)
            : ptys.filter((item) => !backgroundOnly || item.background === true)
      const stoppedTasks =
        kind === "pty" ? [] : params.id ? tasks.filter((item) => item.id === params.id) : tasks

      yield* Effect.forEach(stoppedPtys, (item) => pty.remove(PtyID.make(item.id)), { concurrency: "unbounded" })
      const cancelled = yield* Effect.forEach(stoppedTasks, (item) => jobs.cancel(item.id), { concurrency: "unbounded" })
      const stopped = stoppedPtys.length + cancelled.filter(Boolean).length

      return {
        title: "Process stop",
        metadata: {
          action,
          kind,
          pty_count: stoppedPtys.length,
          task_count: cancelled.filter(Boolean).length,
          stopped,
        },
        output: [
          `stopped: ${stopped}`,
          "",
          stopped ? formatList({ ptys: stoppedPtys, tasks: stoppedTasks }) : "No matching managed process was running.",
        ].join("\n"),
      } satisfies Tool.ExecuteResult<Metadata>
    })

    return {
      description: DESCRIPTION,
      parameters: Parameters,
      execute,
    }
  }),
)
