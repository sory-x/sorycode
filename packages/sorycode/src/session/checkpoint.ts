import type { MessageV2 } from "./message-v2"

export type Kind = "step-start" | "step-finish" | "patch"

export interface Info {
  id: string
  kind: Kind
  messageID: string
  partID: string
  snapshot?: string
  files: string[]
  title?: string
}

export function list(messages: MessageV2.WithParts[]) {
  return messages
    .flatMap((message) =>
      message.parts.flatMap((part): Info[] => {
        if (part.type === "step-start" || part.type === "step-finish") {
          if (!part.snapshot) return []
          return [
            {
              id: `${message.info.id}:${part.id}`,
              kind: part.type,
              messageID: message.info.id,
              partID: part.id,
              snapshot: part.snapshot,
              files: filesAfter(message, part.id),
              title: titleFor(message),
            },
          ]
        }
        if (part.type !== "patch") return []
        return [
          {
            id: `${message.info.id}:${part.id}`,
            kind: "patch",
            messageID: message.info.id,
            partID: part.id,
            snapshot: part.hash,
            files: [...part.files],
            title: titleFor(message),
          },
        ]
      }),
    )
    .toReversed()
}

export function format(checkpoints: Info[]) {
  if (!checkpoints.length) return "No restore checkpoints were found in this session."
  return checkpoints
    .map((checkpoint, index) =>
      [
        `${index + 1}. ${checkpoint.id}`,
        `   kind: ${checkpoint.kind}`,
        checkpoint.title ? `   title: ${checkpoint.title}` : "",
        checkpoint.files.length ? `   files: ${checkpoint.files.join(", ")}` : "",
      ]
        .filter(Boolean)
        .join("\n"),
    )
    .join("\n")
}

function titleFor(message: MessageV2.WithParts) {
  const part = message.parts.find(
    (part) => part.type === "tool" && part.state.status !== "pending" && "title" in part.state && part.state.title,
  )
  if (part?.type !== "tool" || part.state.status === "pending" || !("title" in part.state)) return
  return part.state.title
}

function filesAfter(message: MessageV2.WithParts, partID: string) {
  const index = message.parts.findIndex((part) => part.id === partID)
  if (index < 0) return []
  return message.parts.slice(index + 1).flatMap((part) => (part.type === "patch" ? [...part.files] : []))
}

export * as SessionCheckpoint from "./checkpoint"
