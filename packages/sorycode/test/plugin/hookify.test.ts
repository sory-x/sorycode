import { describe, expect, test } from "bun:test"
import fs from "fs/promises"
import path from "path"
import { HookifyPlugin } from "../../src/plugin/hookify"
import { tmpdir } from "../fixture/fixture"

const input = (worktree: string) =>
  ({
    worktree,
    directory: worktree,
    project: {},
    experimental_workspace: { register() {} },
    serverUrl: new URL("http://localhost:4096"),
  }) as any

describe("hookify plugin", () => {
  test("blocks matching bash commands", async () => {
    await using tmp = await tmpdir()
    await fs.mkdir(path.join(tmp.path, ".sorycode"), { recursive: true })
    await Bun.write(
      path.join(tmp.path, ".sorycode", "hookify.dangerous-rm.local.md"),
      `---
event: bash
field: command
operator: contains
pattern: rm -rf
action: block
message: Do not run destructive recursive removal.
---
`,
    )

    const hooks = await HookifyPlugin(input(tmp.path))
    await expect(
      hooks["tool.execute.before"]!(
        { tool: "bash", sessionID: "session", callID: "call" },
        { args: { command: "rm -rf dist" } },
      ),
    ).rejects.toThrow("Do not run destructive recursive removal.")
  })

  test("adds warnings to matching tool output", async () => {
    await using tmp = await tmpdir()
    await fs.mkdir(path.join(tmp.path, ".sorycode"), { recursive: true })
    await Bun.write(
      path.join(tmp.path, ".sorycode", "hookify.console-log.local.md"),
      `---
event: file
field: content
operator: contains
pattern: console.log
action: warn
message: Avoid leaving console.log in source files.
---
`,
    )

    const hooks = await HookifyPlugin(input(tmp.path))
    const output = { title: "", output: "Wrote file successfully.", metadata: {} }
    await hooks["tool.execute.after"]!(
      {
        tool: "write",
        sessionID: "session",
        callID: "call",
        args: { filePath: "src/app.ts", content: "console.log('debug')" },
      },
      output,
    )

    expect(output.output).toContain("Avoid leaving console.log in source files.")
  })

  test("loads hookify rules from plugin packs", async () => {
    await using tmp = await tmpdir()
    await fs.mkdir(path.join(tmp.path, ".sorycode", "plugins", "safety", "hooks"), { recursive: true })
    await Bun.write(
      path.join(tmp.path, ".sorycode", "plugins", "safety", "hooks", "hookify.no-secret.local.md"),
      `---
event: file
field: content
operator: contains
pattern: SECRET_KEY
action: block
message: Do not write secret keys.
---
`,
    )

    const hooks = await HookifyPlugin(input(tmp.path))
    await expect(
      hooks["tool.execute.before"]!(
        { tool: "write", sessionID: "session", callID: "call" },
        { args: { filePath: "src/config.ts", content: "const SECRET_KEY = 'x'" } },
      ),
    ).rejects.toThrow("Do not write secret keys.")
  })
})
