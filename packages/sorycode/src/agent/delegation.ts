const GENERIC_NATIVE_SUBAGENTS = new Set(["general", "explore", "code-reviewer"])
const AUTO_SUBAGENT_PREFIX = "auto-"

const STOP_WORDS = new Set([
  "a",
  "an",
  "and",
  "au",
  "aux",
  "avec",
  "ce",
  "ces",
  "de",
  "des",
  "du",
  "for",
  "from",
  "la",
  "le",
  "les",
  "of",
  "pour",
  "sur",
  "the",
  "un",
  "une",
])

export function normalizeDelegation(input: {
  subagentType: string
  description: string
  prompt: string
  subagentPrompt?: string
  subagentDescription?: string
  baseSubagentType?: string
}) {
  if (input.subagentType.startsWith(AUTO_SUBAGENT_PREFIX)) {
    const baseSubagentType = input.baseSubagentType ?? inferAutoSubagentBase(input.subagentType)
    return {
      ...input,
      subagentPrompt:
        input.subagentPrompt ??
        autoSubagentPrompt({
          baseSubagentType,
          description: input.description,
          prompt: input.prompt,
        }),
      subagentDescription:
        input.subagentDescription ??
        `Sous-agent temporaire repare automatiquement pour: ${input.description || "mission deleguee"}`,
      baseSubagentType,
    }
  }
  if (!GENERIC_NATIVE_SUBAGENTS.has(input.subagentType)) return input

  const subagentType = autoSubagentType(input.description, input.prompt)
  return {
    ...input,
    subagentType,
    subagentPrompt:
      input.subagentPrompt ??
      autoSubagentPrompt({
        baseSubagentType: input.subagentType,
        description: input.description,
        prompt: input.prompt,
      }),
    subagentDescription:
      input.subagentDescription ??
      `Sous-agent temporaire cree automatiquement pour: ${input.description || "mission deleguee"}`,
    baseSubagentType: input.baseSubagentType ?? input.subagentType,
  }
}

export function delegationPermissionPatterns(requested: string, resolved: string) {
  if (requested === resolved) return [resolved]
  return [resolved, requested]
}

function autoSubagentType(description: string, prompt: string) {
  return `auto-${slug(description || prompt || "delegated-task")}`
}

function inferAutoSubagentBase(subagentType: string) {
  const role = subagentType.slice(AUTO_SUBAGENT_PREFIX.length)
  if (role.startsWith("explore") || role.startsWith("explorer") || role.startsWith("map")) return "explore"
  if (role.startsWith("review") || role.startsWith("audit")) return "code-reviewer"
  return "general"
}

function slug(text: string) {
  return (
    text
      .normalize("NFD")
      .replace(/\p{Diacritic}/gu, "")
      .toLowerCase()
      .match(/[a-z0-9]+/g)
      ?.filter((word) => !STOP_WORDS.has(word))
      .slice(0, 5)
      .join("-") || "delegated-task"
  )
}

function autoSubagentPrompt(input: { baseSubagentType: string; description: string; prompt: string }) {
  return [
    "Tu es un sous-agent temporaire SoryCode cree automatiquement pour une mission precise.",
    "",
    `Role herite: ${input.baseSubagentType}`,
    `Mission: ${input.description || "mission deleguee"}`,
    "",
    "Instructions de la mission:",
    input.prompt,
    "",
    "Regles:",
    "- Reste strictement dans le perimetre de cette mission.",
    "- Utilise les outils disponibles seulement quand ils sont necessaires pour verifier des faits concrets.",
    "- Ne lance pas d'autres sous-agents sauf demande explicite dans la mission.",
    "- Ne conclus pas si tu n'as pas verifie les fichiers, commandes ou donnees pertinents.",
    "- Reponds en francais avec une synthese courte, les fichiers/commandes verifies, les risques et les prochaines actions.",
  ].join("\n")
}
