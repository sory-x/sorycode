import { describe, expect, test } from "bun:test"
import { AutoDelegate } from "@/agent/auto-delegate"

const candidates = [
  { name: "build", mode: "primary" as const },
  { name: "explore", mode: "subagent" as const },
  { name: "general", mode: "subagent" as const },
  { name: "code-reviewer", mode: "subagent" as const },
]

describe("AutoDelegate", () => {
  test("creates mission-specific subagent plans for broad project work", () => {
    const plan = AutoDelegate.plan({
      candidates,
      enabled: true,
      hasExplicitAgent: false,
      text: "etudis ce projet au complet depuis la racine",
    })

    expect(plan).toEqual([
      expect.objectContaining({
        agent: "auto-architecture-inspector",
        baseSubagentType: "explore",
        description: "cartographier architecture",
      }),
    ])
    expect(plan[0]?.subagentPrompt).toContain("sous-agent temporaire")
  })

  test("creates separate plans only for matching independent domains", () => {
    const plan = AutoDelegate.plan({
      candidates,
      enabled: true,
      hasExplicitAgent: false,
      text: "corrige les bugs provider gemini et verifie le build sans casser le desktop",
    })

    expect(plan.map((task) => task.agent)).toEqual([
      "auto-implementation-planner",
      "auto-ui-flow-auditor",
      "auto-provider-flow-auditor",
      "auto-regression-reviewer",
    ])
  })

  test("does not create plans when an explicit agent was requested", () => {
    expect(
      AutoDelegate.plan({
        candidates,
        enabled: true,
        hasExplicitAgent: true,
        text: "@explore etudis ce projet au complet depuis la racine",
      }),
    ).toEqual([])
  })

  test("does not create physical subagents from direct tool inventory questions", () => {
    expect(
      AutoDelegate.plan({
        candidates,
        enabled: true,
        hasExplicitAgent: false,
        text: "liste tes outils disponibles",
      }),
    ).toEqual([])
  })

  test("does not auto-delegate diagnostic questions about stuck agents", () => {
    expect(
      AutoDelegate.plan({
        candidates,
        enabled: true,
        hasExplicitAgent: false,
        text: "etudis pourquoi sorycode se bloque avec les agents et les raisonnements",
      }),
    ).toEqual([])
  })

  test("still delegates when the user explicitly asks to launch agents", () => {
    const plan = AutoDelegate.plan({
      candidates,
      enabled: true,
      hasExplicitAgent: false,
      text: "delegue des agents pour corriger les bugs provider gemini et verifier le build desktop",
    })

    expect(plan.map((task) => task.agent)).toContain("auto-provider-flow-auditor")
    expect(plan.map((task) => task.agent)).toContain("auto-regression-reviewer")
  })

  test("prompt policy forbids fixed default subagent trios", async () => {
    const files = [
      "default.txt",
      "gpt.txt",
      "codex.txt",
      "kimi.txt",
      "gemini.txt",
      "anthropic.txt",
      "trinity.txt",
    ]
    const prompts = await Promise.all(
      files.map((file) => Bun.file(new URL(`../../src/session/prompt/${file}`, import.meta.url)).text()),
    )

    for (const prompt of prompts) {
      expect(prompt).toContain("Never")
      expect(prompt).toContain("fixed")
      expect(prompt).toContain("map/design/review")
      expect(prompt).toContain("subagent_prompt")
    }
  })

  test("tool guidance does not push broad searches into default subagent batches", async () => {
    const files = [
      "../../src/tool/task.txt",
      "../../src/tool/glob.txt",
      "../../src/tool/grep.txt",
      "../../src/tool/agent_job_start.txt",
      "../../src/session/prompt/plan-reminder-anthropic.txt",
    ]
    const texts = await Promise.all(files.map((file) => Bun.file(new URL(file, import.meta.url)).text()))

    for (const text of texts) {
      expect(text).not.toContain("use the Task tool instead")
      expect(text).not.toContain("only use the Explore subagent")
      expect(text).not.toContain("Launch up to 3 Explore agents")
      expect(text).not.toContain("Utilisez-le d'abord")
      expect(text).not.toContain("CRITICAL that you use the Task tool")
    }
  })

  test("SoryCode customization guidance lists orchestration permission keys", async () => {
    const text = await Bun.file(new URL("../../src/skill/prompt/customize-sorycode.md", import.meta.url)).text()
    for (const key of [
      "task_status",
      "process_status",
      "agent_list",
      "agent_send",
      "agent_wait",
      "agent_close",
      "agent_job_start",
      "agent_job_status",
      "browser",
      "repo_clone",
      "repo_overview",
      "lsp",
    ]) {
      expect(text).toContain(key)
    }
    expect(text).not.toContain("doom_loop")
  })

  test("agent inspection commands point to orchestration tools", async () => {
    const texts = await Promise.all(
      [
        "../../src/command/template/agents.txt",
        "../../src/command/template/tools.txt",
        "../../src/command/template/ps.txt",
        "../../src/command/template/stop.txt",
      ].map((file) => Bun.file(new URL(file, import.meta.url)).text()),
    )
    expect(texts.join("\n")).toContain("agent_list")
    expect(texts.join("\n")).toContain("agent_job_status")
    expect(texts.join("\n")).toContain("task_status")
    expect(texts.join("\n")).toContain("process_status")
  })
})
