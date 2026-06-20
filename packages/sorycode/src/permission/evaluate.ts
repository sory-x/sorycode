import { Wildcard } from "@/util/wildcard"

type Rule = {
  permission: string
  pattern: string
  action: "allow" | "deny" | "ask"
  modes?: readonly string[]
  argsPattern?: string
  priority?: number
}

export function evaluate(permission: string, pattern: string, ...rulesets: readonly (readonly Rule[])[]): Rule {
  const match = evaluateWithContext({ permission, pattern }, ...rulesets)
  return match ?? { action: "ask", permission, pattern: "*" }
}

export function evaluateWithContext(
  input: {
    permission: string
    pattern: string
    mode?: string
    args?: unknown
  },
  ...rulesets: readonly (readonly Rule[])[]
): Rule | undefined {
  const args = input.args === undefined ? "" : stableJson(input.args)
  return rulesets
    .flatMap((ruleset, rulesetIndex) => ruleset.map((rule, ruleIndex) => ({ rule, order: rulesetIndex * 1_000_000 + ruleIndex })))
    .filter((item) => {
      if (!Wildcard.match(input.permission, item.rule.permission)) return false
      if (!Wildcard.match(input.pattern, item.rule.pattern)) return false
      if (item.rule.modes?.length && (!input.mode || !item.rule.modes.includes(input.mode))) return false
      if (item.rule.argsPattern && !new RegExp(item.rule.argsPattern).test(args)) return false
      return true
    })
    .sort((a, b) => (a.rule.priority ?? 0) - (b.rule.priority ?? 0) || a.order - b.order)
    .at(-1)?.rule
}

function stableJson(input: unknown): string {
  if (Array.isArray(input)) return `[${input.map(stableJson).join(",")}]`
  if (!input || typeof input !== "object") return JSON.stringify(input)
  return `{${Object.keys(input)
    .sort()
    .map((key) => `${JSON.stringify(key)}:${stableJson((input as Record<string, unknown>)[key])}`)
    .join(",")}}`
}
