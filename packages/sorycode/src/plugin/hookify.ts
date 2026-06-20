import path from "path"
import type { Hooks, PluginInput, Plugin as PluginInstance } from "@sorycode-ai/plugin"
import { Glob } from "@sorycode-ai/core/util/glob"
import { ConfigMarkdown } from "@/config/markdown"

type Rule = {
  name: string
  path: string
  event: "all" | "bash" | "file" | "tool"
  tool: string
  field: string
  operator: "contains" | "regex" | "equals" | "starts_with" | "ends_with" | "not_contains"
  pattern: string
  action: "block" | "warn"
  message: string
}

type ToolInput = { tool: string; sessionID: string; callID: string }
type ToolOutput = { args: unknown }

const DEFAULT_FIELD = "args"
const DEFAULT_OPERATOR = "contains"
const DEFAULT_EVENT = "tool"
const DEFAULT_ACTION = "warn"

export const HookifyPlugin: PluginInstance = async (input: PluginInput): Promise<Hooks> => ({
  "tool.execute.before": async (hook, output) => {
    const matched = (await loadRules(input.worktree)).filter((rule) => ruleMatches(rule, hook, output))
    const blockers = matched.filter((rule) => rule.action === "block")
    if (blockers.length === 0) return
    throw new Error(blockers.map((rule) => `[${rule.name}] ${rule.message}`).join("\n\n"))
  },
  "tool.execute.after": async (hook, output) => {
    const matched = (await loadRules(input.worktree)).filter((rule) =>
      ruleMatches(rule, hook, { args: hook.args ?? {} } as ToolOutput),
    )
    const warnings = matched.filter((rule) => rule.action === "warn")
    if (warnings.length === 0) return
    output.output = [output.output, "", warnings.map((rule) => `[${rule.name}] ${rule.message}`).join("\n\n")].join(
      "\n",
    )
  },
})

async function loadRules(root: string) {
  const files = (
    await Promise.all(
      [".sorycode/hookify.*.local.md", ".sorycode/plugins/*/hooks/hookify.*.local.md"].map((pattern) =>
        Glob.scan(pattern, {
          cwd: root,
          absolute: true,
          dot: true,
          symlink: true,
        }).catch(() => []),
      ),
    )
  ).flat()

  return (
    await Promise.all(
      files.map(async (file) => {
        const md = await ConfigMarkdown.parse(file).catch(() => undefined)
        if (!md) return
        if (md.data.disable === true) return
        if (typeof md.data.pattern !== "string") return
        return {
          name: typeof md.data.name === "string" ? md.data.name : path.basename(file, ".local.md"),
          path: file,
          event: parseEvent(md.data.event),
          tool: typeof md.data.tool === "string" ? md.data.tool : "*",
          field: typeof md.data.field === "string" ? md.data.field : DEFAULT_FIELD,
          operator: parseOperator(md.data.operator),
          pattern: md.data.pattern,
          action: md.data.action === "block" ? "block" : DEFAULT_ACTION,
          message:
            typeof md.data.message === "string"
              ? md.data.message
              : md.content.trim() || `Hookify rule matched ${path.basename(file)}`,
        } satisfies Rule
      }),
    )
  ).filter((rule): rule is Rule => rule !== undefined)
}

function parseEvent(value: unknown): Rule["event"] {
  if (value === "all" || value === "bash" || value === "file" || value === "tool") return value
  return DEFAULT_EVENT
}

function parseOperator(value: unknown): Rule["operator"] {
  if (
    value === "contains" ||
    value === "regex" ||
    value === "equals" ||
    value === "starts_with" ||
    value === "ends_with" ||
    value === "not_contains"
  )
    return value
  return DEFAULT_OPERATOR
}

function ruleMatches(rule: Rule, hook: ToolInput, output: ToolOutput) {
  if (!matchesEvent(rule.event, hook.tool)) return false
  if (rule.tool !== "*" && rule.tool !== hook.tool) return false
  return matchesValue(rule.operator, valueAt(output.args, rule.field), rule.pattern)
}

function matchesEvent(event: Rule["event"], tool: string) {
  if (event === "all" || event === "tool") return true
  if (event === "bash") return tool === "bash"
  return tool === "write" || tool === "edit" || tool === "apply_patch"
}

function valueAt(args: unknown, field: string): string {
  if (field === DEFAULT_FIELD) return stringify(args)
  const current = field.split(".").reduce((value, key) => {
    if (!value || typeof value !== "object") return undefined
    return (value as Record<string, unknown>)[key]
  }, args)
  return stringify(current)
}

function stringify(value: unknown) {
  if (typeof value === "string") return value
  if (value === undefined || value === null) return ""
  return JSON.stringify(value)
}

function matchesValue(operator: Rule["operator"], value: string, pattern: string) {
  if (operator === "contains") return value.includes(pattern)
  if (operator === "equals") return value === pattern
  if (operator === "starts_with") return value.startsWith(pattern)
  if (operator === "ends_with") return value.endsWith(pattern)
  if (operator === "not_contains") return !value.includes(pattern)
  try {
    return new RegExp(pattern, "i").test(value)
  } catch {
    return false
  }
}
