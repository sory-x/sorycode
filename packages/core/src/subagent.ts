export type ToolStateLike = {
  status?: string
  input?: Record<string, unknown>
  title?: unknown
  metadata?: Record<string, unknown>
  time?: {
    start?: number
    end?: number
  }
}

export type ToolPartLike = {
  type?: string
  sessionID?: string
  tool?: string
  state: ToolStateLike
  metadata?: Record<string, unknown>
}

export type PartLike = {
  type?: string
  text?: string
  synthetic?: boolean
}

export type MessageLike = {
  id: string
  role?: string
}

export type SessionLike = {
  id: string
  title?: string
  parentID?: string
  agent?: string
  time?: {
    created?: number
    updated?: number
  }
}

export type SessionStatusLike =
  | undefined
  | {
      type: string
      message?: string
    }

export function text(value: unknown) {
  if (typeof value !== "string") return undefined
  return value.trim() || undefined
}

export function number(value: unknown) {
  if (typeof value !== "number" || !Number.isFinite(value)) return undefined
  return value
}

export function metadata(part: ToolPartLike, key: string) {
  return part.state.metadata?.[key] ?? part.metadata?.[key]
}

export function taskSessionID(part: ToolPartLike) {
  if (part.tool !== "task") return undefined
  return text(metadata(part, "sessionId")) ?? text(metadata(part, "sessionID")) ?? text(metadata(part, "session_id"))
}

export function taskParentSessionID(part: ToolPartLike) {
  if (part.tool !== "task") return undefined
  return (
    text(metadata(part, "parentSessionId")) ??
    text(metadata(part, "parentSessionID")) ??
    text(metadata(part, "parent_session_id"))
  )
}

export function inputLabel(input: Record<string, unknown> | undefined) {
  if (!input) return undefined

  const description = text(input.description)
  if (description) return description

  const command = text(input.command)
  if (command) return command

  const filePath = text(input.filePath) ?? text(input.filepath)
  if (filePath) return filePath

  const pattern = text(input.pattern)
  if (pattern) return pattern

  const query = text(input.query)
  if (query) return query

  const url = text(input.url)
  if (url) return url

  const path = text(input.path)
  if (path) return path

  return text(input.prompt)
}

export function stateTitle(part: ToolPartLike) {
  return text(part.state.title)
}

export function taskDescription(part: ToolPartLike) {
  return text(part.state.input?.description) ?? stateTitle(part) ?? inputLabel(part.state.input)
}

export function taskDescriptionForSession(part: ToolPartLike, sessionID: string) {
  if (part.type !== "tool" || part.tool !== "task") return undefined
  if (taskSessionID(part) !== sessionID) return undefined
  return taskDescription(part)
}

export function taskStatus(part: ToolPartLike) {
  if (part.state.status === "error") return "error" as const
  if (part.state.status === "completed") return "completed" as const
  return "running" as const
}

export function taskToolCalls(part: ToolPartLike) {
  return number(metadata(part, "toolcalls")) ?? number(metadata(part, "toolCalls")) ?? number(metadata(part, "calls"))
}

export function taskUpdatedAt(part: ToolPartLike, fallback = Date.now()) {
  if (!part.state.time) return fallback
  return part.state.time.end ?? part.state.time.start ?? fallback
}

export function stripSubagentTitleSuffix(value: string | undefined) {
  return text(value?.replace(/\s+\(@[^)]+ subagent\)$/, ""))
}

export function childSessions<T extends SessionLike>(sessions: readonly T[], parentID: string | undefined) {
  if (!parentID) return []
  return sessions.filter((item) => item.parentID === parentID)
}

export function childSessionIDs(sessions: readonly SessionLike[], parentID: string | undefined) {
  return new Set(childSessions(sessions, parentID).map((item) => item.id))
}

export function descendantSessionIDs(sessions: readonly SessionLike[], sessionID: string | undefined) {
  if (!sessionID) return []
  const byParent = sessions.reduce((acc, item) => {
    if (!item.parentID) return acc
    acc.set(item.parentID, [...(acc.get(item.parentID) ?? []), item.id])
    return acc
  }, new Map<string, string[]>())
  const seen = new Set([sessionID])
  const ids = [sessionID]
  for (const id of ids) {
    for (const child of byParent.get(id) ?? []) {
      if (seen.has(child)) continue
      seen.add(child)
      ids.push(child)
    }
  }
  return ids
}

export function sessionActive(status: SessionStatusLike) {
  return !!status && status.type !== "idle"
}

export function sessionStatusLabel(status: SessionStatusLike) {
  if (!status || status.type === "idle") return "idle"
  if (status.type === "busy") return "working"
  if (status.type === "retry") return `retrying: ${status.message ?? ""}`.trim()
  return "working"
}

export function titlecase(value: string) {
  return value.replace(/\b\w/g, (match) => match.toUpperCase())
}

export function sessionLabel(session: SessionLike) {
  return titlecase(text(session.agent) ?? text(session.title?.match(/@([A-Za-z0-9_-]+) subagent/)?.[1]) ?? "Subagent")
}

export function siblingPosition(sessions: readonly SessionLike[], session: SessionLike | undefined) {
  if (!session?.parentID) return { index: 0, total: 0 }
  const siblings = childSessions(sessions, session.parentID).toSorted(
    (a, b) => (a.time?.created ?? 0) - (b.time?.created ?? 0),
  )
  return {
    index: siblings.findIndex((item) => item.id === session.id) + 1,
    total: siblings.length,
  }
}

export function runningToolCount(messages: readonly MessageLike[], parts: Record<string, readonly PartLike[] | undefined>) {
  return messages.flatMap((message) =>
    (parts[message.id] ?? []).filter(
      (part): part is ToolPartLike =>
        part.type === "tool" &&
        (part as ToolPartLike).state !== undefined &&
        ((part as ToolPartLike).state.status === "pending" || (part as ToolPartLike).state.status === "running"),
    ),
  ).length
}

export function lastMessage(messages: readonly MessageLike[], parts: Record<string, readonly PartLike[] | undefined>) {
  const message = messages.findLast((item) => item.role === "assistant" || item.role === "user")
  if (!message) return undefined
  const value = (parts[message.id] ?? [])
    .filter((part) => part.type === "text" && !part.synthetic)
    .map((part) => text(part.text))
    .find((part) => part !== undefined)
  if (!value) return message.role === "assistant" ? "Assistant response" : "User prompt"
  return value.length > 90 ? `${value.slice(0, 87)}...` : value
}

export function hideInheritedTask(input: {
  part: PartLike
  routeSessionID: string
  routeParentID?: string
  sessions: readonly SessionLike[]
}) {
  if (input.part.type !== "tool" || (input.part as ToolPartLike).tool !== "task") return false
  const part = input.part as ToolPartLike
  const parentSessionID = taskParentSessionID(part)
  if (parentSessionID) return parentSessionID !== input.routeSessionID
  if (part.sessionID && part.sessionID !== input.routeSessionID) return true
  if (!input.routeParentID) return false
  if (part.sessionID === input.routeSessionID) return false
  const id = taskSessionID(part)
  const target = id ? input.sessions.find((session) => session.id === id) : undefined
  if (target) return target.parentID === input.routeParentID && target.id !== input.routeSessionID
  return true
}
