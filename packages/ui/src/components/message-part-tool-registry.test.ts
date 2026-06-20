import { describe, expect, test } from "bun:test"

const tools = [
  "task",
  "task_status",
  "agent_list",
  "agent_send",
  "agent_wait",
  "agent_close",
  "agent_job_start",
  "agent_job_status",
  "process_status",
  "repo_clone",
  "repo_overview",
  "browser",
  "lsp",
]

describe("message part tool registry", () => {
  const source = Bun.file(new URL("./message-part.tsx", import.meta.url)).text()

  for (const tool of tools) {
    test(`registers ${tool}`, async () => {
      expect(await source).toContain(`name: "${tool}"`)
    })
  }
})
