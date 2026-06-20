import type { MessageV2 } from "./message-v2"

export type Status = MessageV2.ToolState["status"]

export interface Info {
  id: string
  messageID: string
  partID: string
  callID: string
  tool: string
  status: Status
  title?: string
  files: string[]
  startedAt?: number
  endedAt?: number
  error?: string
}

export interface Report {
  tools: Info[]
  summary: Record<Status, number>
}

export function report(messages: MessageV2.WithParts[]): Report {
  const tools = list(messages)
  return {
    tools,
    summary: {
      pending: tools.filter((tool) => tool.status === "pending").length,
      running: tools.filter((tool) => tool.status === "running").length,
      completed: tools.filter((tool) => tool.status === "completed").length,
      error: tools.filter((tool) => tool.status === "error").length,
    },
  }
}

export function list(messages: MessageV2.WithParts[]) {
  return messages
    .flatMap((message) =>
      message.parts.flatMap((part): Info[] => {
        if (part.type !== "tool") return []
        return [
          {
            id: `${message.info.id}:${part.callID}`,
            messageID: message.info.id,
            partID: part.id,
            callID: part.callID,
            tool: part.tool,
            status: part.state.status,
            title: title(part.state),
            files: filesAfter(message, part.id),
            startedAt: "time" in part.state ? part.state.time.start : undefined,
            endedAt: "time" in part.state && "end" in part.state.time ? part.state.time.end : undefined,
            error: part.state.status === "error" ? part.state.error : undefined,
          },
        ]
      }),
    )
    .toReversed()
}

export function format(input: Report) {
  if (!input.tools.length) return "No tool calls were found in this session."
  return [
    `tools: ${input.tools.length} (${input.summary.running} running, ${input.summary.pending} pending, ${input.summary.completed} completed, ${input.summary.error} error)`,
    "",
    ...input.tools.map((tool, index) =>
      [
        `${index + 1}. ${tool.tool} ${tool.callID}`,
        `   state: ${tool.status}`,
        tool.title ? `   title: ${tool.title}` : "",
        tool.files.length ? `   files: ${tool.files.join(", ")}` : "",
        tool.error ? `   error: ${tool.error}` : "",
      ]
        .filter(Boolean)
        .join("\n"),
    ),
  ].join("\n")
}

function title(state: MessageV2.ToolState) {
  if ("title" in state && state.title) return state.title
  return undefined
}

function filesAfter(message: MessageV2.WithParts, partID: string) {
  const index = message.parts.findIndex((part) => part.id === partID)
  if (index < 0) return []
  return message.parts.slice(index + 1).flatMap((part) => (part.type === "patch" ? [...part.files] : []))
}

export * as SessionToolState from "./tool-state"
