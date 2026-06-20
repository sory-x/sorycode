import { describe, expect, test } from "bun:test"
import { SessionCheckpoint } from "../../src/session/checkpoint"
import { MessageID, PartID, SessionID } from "../../src/session/schema"
import type { MessageV2 } from "../../src/session/message-v2"
import { ModelID, ProviderID } from "../../src/provider/schema"

const sessionID = SessionID.make("ses_test")

function assistant(parts: MessageV2.Part[]): MessageV2.WithParts {
  return {
    info: {
      id: MessageID.make("msg_assistant"),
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

describe("session checkpoint", () => {
  test("lists snapshot and patch restore points in recent-first order", () => {
    const checkpoints = SessionCheckpoint.list([
      assistant([
        {
          id: PartID.make("prt_start"),
          sessionID,
          messageID: MessageID.make("msg_assistant"),
          type: "step-start",
          snapshot: "before",
        },
        {
          id: PartID.make("prt_tool"),
          sessionID,
          messageID: MessageID.make("msg_assistant"),
          type: "tool",
          callID: "call_1",
          tool: "write",
          state: {
            status: "completed",
            input: {},
            output: "ok",
            title: "Write file",
            metadata: {},
            time: { start: 1, end: 2 },
          },
        },
        {
          id: PartID.make("prt_patch"),
          sessionID,
          messageID: MessageID.make("msg_assistant"),
          type: "patch",
          hash: "before",
          files: ["a.ts"],
        },
        {
          id: PartID.make("prt_finish"),
          sessionID,
          messageID: MessageID.make("msg_assistant"),
          type: "step-finish",
          reason: "stop",
          snapshot: "after",
          cost: 0,
          tokens: {
            input: 0,
            output: 0,
            reasoning: 0,
            cache: { read: 0, write: 0 },
          },
        },
      ]),
    ])

    expect(checkpoints.map((item) => item.kind)).toEqual(["step-finish", "patch", "step-start"])
    expect(checkpoints[2]).toMatchObject({
      id: "msg_assistant:prt_start",
      snapshot: "before",
      files: ["a.ts"],
      title: "Write file",
    })
  })

  test("formats checkpoints for command output", () => {
    expect(
      SessionCheckpoint.format([
        {
          id: "msg:part",
          kind: "patch",
          messageID: "msg",
          partID: "part",
          snapshot: "hash",
          files: ["a.ts", "b.ts"],
          title: "Edit files",
        },
      ]),
    ).toContain("files: a.ts, b.ts")
    expect(SessionCheckpoint.format([])).toBe("No restore checkpoints were found in this session.")
  })
})
