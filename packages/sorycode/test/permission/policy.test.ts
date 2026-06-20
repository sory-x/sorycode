import { describe, expect, test } from "bun:test"
import { PermissionPolicy } from "../../src/permission/policy"

describe("permission policy report", () => {
  test("summarizes rules and empty policy fallback", () => {
    const result = PermissionPolicy.report()

    expect(result.rules).toEqual([])
    expect(result.summary).toEqual({ allow: 0, ask: 0, deny: 0 })
    expect(result.findings).toEqual([
      {
        level: "info",
        message: "No explicit permission policy is configured; tool calls fall back to interactive ask.",
      },
    ])
  })

  test("flags broad high-risk allow rules", () => {
    const result = PermissionPolicy.report({
      "*": "allow",
      bash: "allow",
      edit: { "src/*": "allow" },
    })

    expect(result.findings.map((item) => item.message)).toContain(
      "Wildcard allow grants every current and future tool without confirmation.",
    )
    expect(result.findings.map((item) => item.message)).toContain(
      "Unscoped allow for bash can execute without confirmation; prefer narrower patterns when possible.",
    )
    expect(result.findings.some((item) => item.rule?.permission === "edit")).toBe(false)
  })

  test("reports later rules that can override earlier rules", () => {
    const result = PermissionPolicy.report({
      bash: "allow",
      "*": "deny",
    })

    expect(result.findings).toContainEqual({
      level: "warning",
      message: "This rule may be overridden later by * * -> deny; SoryCode uses the last matching permission rule.",
      rule: { permission: "bash", pattern: "*", action: "allow" },
    })
  })

  test("keeps MCP-style permission keys quiet and annotates unknown keys", () => {
    const result = PermissionPolicy.report({
      mcp_browser: "ask",
      custom_tool: "deny",
    })

    expect(result.findings.some((item) => item.rule?.permission === "mcp_browser")).toBe(false)
    expect(result.findings).toContainEqual({
      level: "info",
      message: "Permission key is not a built-in tool; it will only match a custom or MCP-compatible tool name.",
      rule: { permission: "custom_tool", pattern: "*", action: "deny" },
    })
  })

  test("formats a readable report", () => {
    const text = PermissionPolicy.format(PermissionPolicy.report({ bash: { "git *": "ask" } }))

    expect(text).toContain("SoryCode permission policy")
    expect(text).toContain("Rules: 1 (0 allow, 1 ask, 0 deny)")
    expect(text).toContain("1. bash git * -> ask")
  })

  test("formats advanced rule metadata", () => {
    const text = PermissionPolicy.format({
      rules: [
        {
          permission: "bash",
          pattern: "*",
          action: "deny",
          priority: 100,
          modes: ["plan"],
          argsPattern: '"command":"rm',
        },
      ],
      findings: [],
      summary: { allow: 0, ask: 0, deny: 1 },
    })

    expect(text).toContain('1. bash * -> deny priority=100 modes=plan argsPattern="command":"rm')
  })
})
