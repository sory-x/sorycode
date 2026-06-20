import { describe, expect, test } from "bun:test"
import * as Subagent from "@sorycode-ai/core/subagent"

const taskPart = (metadata: Record<string, unknown>, input: Record<string, unknown> = {}) => ({
  type: "tool",
  tool: "task",
  state: {
    status: "running",
    input,
    metadata,
  },
})

describe("subagent shared helpers", () => {
  test("recognizes child session ids across CLI and desktop metadata shapes", () => {
    expect(Subagent.taskSessionID(taskPart({ sessionId: "child-a" }))).toBe("child-a")
    expect(Subagent.taskSessionID(taskPart({ sessionID: "child-b" }))).toBe("child-b")
    expect(Subagent.taskSessionID(taskPart({ session_id: "child-c" }))).toBe("child-c")
  })

  test("derives the same child description fallback used by CLI tabs and desktop titles", () => {
    expect(Subagent.taskDescription(taskPart({ sessionId: "child-a" }, { description: "Explore project" }))).toBe(
      "Explore project",
    )
    expect(Subagent.taskDescription({ ...taskPart({ sessionId: "child-a" }), state: { title: "Review risk" } })).toBe(
      "Review risk",
    )
    expect(Subagent.taskDescription(taskPart({ sessionId: "child-a" }, { command: "bun typecheck" }))).toBe(
      "bun typecheck",
    )
  })

  test("matches descriptions for one child without leaking to sibling sessions", () => {
    expect(
      Subagent.taskDescriptionForSession(taskPart({ sessionID: "child-a" }, { description: "Trace runtime" }), "child-a"),
    ).toBe("Trace runtime")
    expect(
      Subagent.taskDescriptionForSession(taskPart({ sessionID: "child-a" }, { description: "Trace runtime" }), "child-b"),
    ).toBeUndefined()
  })

  test("walks descendants and direct child sessions for shared CLI and desktop blockers", () => {
    const sessions = [
      { id: "root" },
      { id: "child-a", parentID: "root" },
      { id: "grand-a", parentID: "child-a" },
      { id: "child-b", parentID: "root" },
    ]

    expect(Subagent.childSessions(sessions, "root").map((item) => item.id)).toEqual(["child-a", "child-b"])
    expect(Subagent.descendantSessionIDs(sessions, "root")).toEqual(["root", "child-a", "child-b", "grand-a"])
  })

  test("hides inherited subagent task parts outside the owning child session", () => {
    const sessions = [{ id: "child-a", parentID: "root" }]
    const part = {
      type: "tool",
      tool: "task",
      sessionID: "root",
      state: {
        status: "completed",
        input: {},
        metadata: {
          sessionId: "child-a",
        },
      },
    }

    expect(Subagent.hideInheritedTask({ part, routeSessionID: "root", sessions })).toBe(false)
    expect(Subagent.hideInheritedTask({ part, routeSessionID: "child-a", routeParentID: "root", sessions })).toBe(true)
  })
})
