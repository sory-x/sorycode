import type { ConfigPermission } from "@/config/permission"
import { fromConfig, type Rule, type Ruleset } from "."
import { bashPatternRisk } from "./exec-policy"

export type FindingLevel = "error" | "warning" | "info"

export interface Finding {
  level: FindingLevel
  message: string
  rule?: Rule
}

export interface Report {
  rules: Ruleset
  findings: Finding[]
  summary: {
    allow: number
    ask: number
    deny: number
  }
}

const BUILTIN_PERMISSIONS = new Set([
  "*",
  "bash",
  "browser",
  "doom_loop",
  "edit",
  "external_directory",
  "glob",
  "grep",
  "list",
  "lsp",
  "process",
  "question",
  "read",
  "repo_clone",
  "repo_overview",
  "skill",
  "task",
  "todowrite",
  "webfetch",
  "websearch",
])

const HIGH_RISK_PERMISSIONS = new Set(["*", "bash", "edit", "external_directory", "process", "repo_clone", "task"])

export function report(permission: ConfigPermission.Info = {}): Report {
  const rules = fromConfig(permission)
  return {
    rules,
    findings: [
      ...emptyPolicyFinding(rules),
      ...rules.flatMap((rule, index) => [
        ...unknownPermissionFindings(rule),
        ...highRiskAllowFindings(rule),
        ...bashPrefixFindings(rule),
        ...shadowFindings(rule, rules.slice(index + 1)),
      ]),
    ],
    summary: {
      allow: rules.filter((rule) => rule.action === "allow").length,
      ask: rules.filter((rule) => rule.action === "ask").length,
      deny: rules.filter((rule) => rule.action === "deny").length,
    },
  }
}

export function format(input: Report) {
  return [
    "SoryCode permission policy",
    "",
    `Rules: ${input.rules.length} (${input.summary.allow} allow, ${input.summary.ask} ask, ${input.summary.deny} deny)`,
    "",
    input.rules.length
      ? input.rules
          .map((rule, index) => `${index + 1}. ${formatRule(rule)}`)
          .join("\n")
      : "No explicit rules. SoryCode will ask when a tool needs permission.",
    "",
    input.findings.length
      ? input.findings
          .map((finding) =>
            [
              `[${finding.level}] ${finding.message}`,
              finding.rule ? `  rule: ${formatRule(finding.rule)}` : "",
            ]
              .filter(Boolean)
              .join("\n"),
          )
          .join("\n")
      : "No policy findings.",
  ].join("\n")
}

function formatRule(rule: Rule) {
  return [
    `${rule.permission} ${rule.pattern} -> ${rule.action}`,
    rule.priority === undefined ? "" : `priority=${rule.priority}`,
    rule.modes?.length ? `modes=${rule.modes.join(",")}` : "",
    rule.argsPattern ? `argsPattern=${rule.argsPattern}` : "",
  ]
    .filter(Boolean)
    .join(" ")
}

function emptyPolicyFinding(rules: Ruleset): Finding[] {
  if (rules.length) return []
  return [
    {
      level: "info",
      message: "No explicit permission policy is configured; tool calls fall back to interactive ask.",
    },
  ]
}

function unknownPermissionFindings(rule: Rule): Finding[] {
  if (BUILTIN_PERMISSIONS.has(rule.permission)) return []
  if (rule.permission.startsWith("mcp_")) return []
  return [
    {
      level: "info",
      message: "Permission key is not a built-in tool; it will only match a custom or MCP-compatible tool name.",
      rule,
    },
  ]
}

function highRiskAllowFindings(rule: Rule): Finding[] {
  if (rule.action !== "allow") return []
  if (!HIGH_RISK_PERMISSIONS.has(rule.permission)) return []
  if (rule.pattern !== "*") return []
  return [
    {
      level: rule.permission === "*" ? "error" : "warning",
      message:
        rule.permission === "*"
          ? "Wildcard allow grants every current and future tool without confirmation."
          : `Unscoped allow for ${rule.permission} can execute without confirmation; prefer narrower patterns when possible.`,
      rule,
    },
  ]
}

function bashPrefixFindings(rule: Rule): Finding[] {
  if (rule.permission !== "bash") return []
  if (rule.action !== "allow") return []
  const risk = bashPatternRisk(rule.pattern)
  if (risk === "safe") return []
  return [
    {
      level: risk === "dangerous" ? "error" : "warning",
      message:
        risk === "dangerous"
          ? "Bash allow pattern covers a dangerous command family; prefer one-time approval or a narrower exact command."
          : "Bash allow pattern is too broad to be a safe reusable prefix; include a concrete subcommand or exact command.",
      rule,
    },
  ]
}

function shadowFindings(rule: Rule, later: Ruleset): Finding[] {
  const shadow = later.find(
    (item) =>
      item.permission === "*" ||
      item.permission === rule.permission ||
      (item.permission.endsWith("*") && rule.permission.startsWith(item.permission.slice(0, -1))),
  )
  if (!shadow) return []
  if (shadow.permission !== "*" && shadow.pattern !== "*" && shadow.pattern !== rule.pattern) return []
  if (shadow.action === rule.action) return []
  return [
    {
      level: "warning",
      message: `This rule may be overridden later by ${shadow.permission} ${shadow.pattern} -> ${shadow.action}; SoryCode uses the last matching permission rule.`,
      rule,
    },
  ]
}

export * as PermissionPolicy from "./policy"
