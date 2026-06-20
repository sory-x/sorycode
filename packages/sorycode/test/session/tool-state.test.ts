import { describe, expect, test } from "bun:test"
import { SessionToolState } from "../../src/session/tool-state"
import { MessageID, PartID, SessionID } from "../../src/session/schema"
import type { MessageV2 } from "../../src/session/message-v2"
import { ModelID, ProviderID } from "../../src/provider/schema"

const sessionID = SessionID.make("ses_tools")
const messageID = MessageID.make("msg_tools")

function assistant(parts: MessageV2.Part[]): MessageV2.WithParts {
  return {
    info: {
      id: messageID,
      sessionID,
      role: "assistant",
      parentID: MessageID.make("msg_user"),
      agent: "build",
      mode: "build",
      path: { cwd: "/tmp/project", root: "/tmp/project" },
      cost: 0,
      tokens: {
        input: 0,
        output: 0,
        reasoning: 0,
        cache: { read: 0, write: 0 },
      },
      modelID: ModelID.make("model"),
      providerID: ProviderID.make("provider"),
      time: { created: 1 },
    },
    parts,
  }
}

describe("session tool state", () => {
  test("summarizes tool calls with files and errors", () => {
    const result = SessionToolState.report([
      assistant([
        {
          id: PartID.make("prt_write"),
          sessionID,
          messageID,
          type: "tool",
          callID: "call_write",
          tool: "write",
          state: {
            status: "completed",
            input: {},
            output: "ok",
            title: "Write app.ts",
            metadata: {},
            time: { start: 1, end: 2 },
          },
        },
        {
          id: PartID.make("prt_patch"),
          sessionID,
          messageID,
          type: "patch",
          hash: "hash",
          files: ["app.ts"],
        },
        {
          id: PartID.make("prt_bash"),
          sessionID,
          messageID,
          type: "tool",
          callID: "call_bash",
          tool: "bash",
          state: {
            status: "error",
            input: {},
            error: "command failed",
            time: { start: 3, end: 4 },
          },
        },
      ]),
    ])

    expect(result.summary).toEqual({ pending: 0, running: 0, completed: 1, error: 1 })
    expect(result.tools.map((tool) => tool.callID)).toEqual(["call_bash", "call_write"])
    expect(result.tools[1]).toMatchObject({
      tool: "write",
      title: "Write app.ts",
      files: ["app.ts"],
      startedAt: 1,
      endedAt: 2,
    })
    expect(result.tools[0].error).toBe("command failed")
  })

  test("formats a compact report", () => {
    const text = SessionToolState.format({
      summary: { pending: 0, running: 1, completed: 0, error: 0 },
      tools: [
        {
          id: "msg:call",
          messageID: "msg",
          partID: "part",
          callID: "call",
          tool: "task",
          status: "running",
          files: [],
          title: "Explore API",
        },
      ],
    })

    expect(text).toContain("tools: 1 (1 running, 0 pending, 0 completed, 0 error)")
    expect(text).toContain("task call")
    expect(SessionToolState.format({ summary: { pending: 0, running: 0, completed: 0, error: 0 }, tools: [] })).toBe(
      "No tool calls were found in this session.",
    )
  })
})
