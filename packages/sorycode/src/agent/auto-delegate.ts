export * as AutoDelegate from "./auto-delegate"

export type Candidate = {
  name: string
  mode: "subagent" | "primary" | "all"
  hidden?: boolean
  description?: string
}

export type Task = {
  agent: string
  description: string
  prompt: string
  subagentPrompt?: string
  baseSubagentType?: string
}

type Input = {
  text: string
  candidates: Candidate[]
  hasExplicitAgent: boolean
  enabled: boolean
}

export function plan(input: Input): Task[] {
  if (!input.enabled) return []
  if (input.hasExplicitAgent) return []

  const text = normalize(input.text)
  if (!text) return []
  if (isDirectInventoryQuestion(text)) return []
  if (isAgentDiagnosticQuestion(text) && !hasExplicitDelegationIntent(text)) return []
  if (!isBroadWork(text)) return []

  return [
    needsArchitecture(text) ? architectureTask(input.text) : undefined,
    needsImplementation(text) ? implementationTask(input.text) : undefined,
    needsUi(text) ? uiTask(input.text) : undefined,
    needsProvider(text) ? providerTask(input.text) : undefined,
    needsVerification(text) ? verificationTask(input.text) : undefined,
  ]
    .filter((task): task is Task => task !== undefined)
    .filter((task) => hasCandidate(input.candidates, task.baseSubagentType ?? task.agent))
    .slice(0, 4)
}

const DIRECT_INVENTORY_PATTERNS = [
  /\b(liste|list|affiche|montre|show)\b.*\b(outils|tools|agents?|subagents?|providers?)\b/,
  /\b(quels?|what)\b.*\b(outils|tools|agents?|subagents?|providers?)\b/,
]

const BROAD_PATTERNS = [
  /\b(etudis|etudie|analyse|analyze|audit|inspecte|explore)\b.*\b(projet|repo|codebase|dossier|architecture|complet|entier)\b/,
  /\b(corrige|corriger|fix|ameliore|ameliorer|refactor|renforce|renforcer|modernise|moderniser|robuste|fluide)\b.*\b(projet|repo|codebase|dossier|architecture|desktop|cli|ui|interface|provider|modele|tool|outil|build|typecheck|test)\b/,
  /\b(build|typecheck|test|desktop|cli|ui|interface|provider|modele)\b.*\b(probleme|bug|bloque|faible|robuste|coherent)\b/,
]

const AGENT_DIAGNOSTIC_PATTERNS = [
  /\b(pourquoi|why|est ce que|est-ce que|explique|analyse pourquoi|etudis pourquoi)\b.*\b(agents?|subagents?|sous agents?|sous-agents?|thinking|raisonnement|raisonements?|reflexion|reflexions?)\b/,
  /\b(agents?|subagents?|sous agents?|sous-agents?)\b.*\b(probleme|bug|bloque|bloquer|plante|immobile|lent|faible)\b/,
]

function normalize(text: string) {
  return text
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .trim()
}

function hasCandidate(candidates: Candidate[], agent: string) {
  if (!["general", "explore", "code-reviewer"].includes(agent)) return true
  return candidates.some((candidate) => !candidate.hidden && candidate.name === agent && candidate.mode !== "primary")
}

function isDirectInventoryQuestion(text: string) {
  return DIRECT_INVENTORY_PATTERNS.some((pattern) => pattern.test(text))
}

function isBroadWork(text: string) {
  if (text.split(/\s+/).length < 4) return false
  return BROAD_PATTERNS.some((pattern) => pattern.test(text))
}

function isAgentDiagnosticQuestion(text: string) {
  return AGENT_DIAGNOSTIC_PATTERNS.some((pattern) => pattern.test(text))
}

function hasExplicitDelegationIntent(text: string) {
  return /\b(delegue|deleguer|delegation|lance|lancer|cree|creer|utilise|utiliser)\b.*\b(agents?|subagents?|sous agents?|sous-agents?)\b/.test(
    text,
  )
}

function needsArchitecture(text: string) {
  return /\b(etudis|etudie|analyse|analyze|explore|architecture|complet|entier|repo|codebase|dossier|structure)\b/.test(text)
}

function needsImplementation(text: string) {
  return /\b(corrige|corriger|fix|implemente|implant|code|refactor|renforce|renforcer|ameliore|ameliorer|coherent|robuste)\b/.test(
    text,
  )
}

function needsUi(text: string) {
  return /\b(ui|interface|desktop|fenetre|bloc|box|carte|tool|outils|subagent|agent|fluide|moderne|jolie)\b/.test(text)
}

function needsProvider(text: string) {
  return /\b(provider|fournisseur|modele|model|login|auth|gemini|openai|mistral|openrouter|vertex)\b/.test(text)
}

function needsVerification(text: string) {
  return /\b(test|typecheck|build|bug|erreur|regression|permission|securite|coherence|verifie|reverifie)\b/.test(text)
}

function architectureTask(text: string): Task {
  return missionTask({
    agent: "auto-architecture-inspector",
    base: "explore",
    description: "cartographier architecture",
    text,
    focus: "cartographier les fichiers, flux runtime, points d'entree, dependances et zones a risque sans modifier le code",
    output: "fichiers lus, flux principaux, risques, points a modifier ensuite",
  })
}

function implementationTask(text: string): Task {
  return missionTask({
    agent: "auto-implementation-planner",
    base: "general",
    description: "preparer implementation",
    text,
    focus: "identifier le plus petit changement correct, les fichiers a modifier, les contraintes de compatibilite et les verifications",
    output: "plan d'implementation court, fichiers concernes, risques, commandes de verification",
  })
}

function uiTask(text: string): Task {
  return missionTask({
    agent: "auto-ui-flow-auditor",
    base: "general",
    description: "auditer interface",
    text,
    focus: "verifier les composants UI, overflow, responsive, accessibilite, coherence visuelle et separation des reglages",
    output: "problemes UI concrets, selectors/fichiers, corrections recommandees, risques desktop",
  })
}

function providerTask(text: string): Task {
  return missionTask({
    agent: "auto-provider-flow-auditor",
    base: "general",
    description: "auditer providers",
    text,
    focus: "tracer authentification, selection modele, transformation provider, outils disponibles et differences entre providers",
    output: "flux provider, incoherences trouvees, fichiers exacts, verification attendue",
  })
}

function verificationTask(text: string): Task {
  return missionTask({
    agent: "auto-regression-reviewer",
    base: "code-reviewer",
    description: "verifier regressions",
    text,
    focus: "chercher bugs, regressions, permissions, securite, tests manquants et effets de bord",
    output: "findings ordonnes par severite avec fichiers/lignes et commandes de verification",
  })
}

function missionTask(input: {
  agent: string
  base: string
  description: string
  text: string
  focus: string
  output: string
}): Task {
  return {
    agent: input.agent,
    description: input.description,
    baseSubagentType: input.base,
    subagentPrompt: [
      "Tu es un sous-agent temporaire SoryCode cree pour une mission precise.",
      `Base: ${input.base}`,
      `Mission utilisateur: ${input.text}`,
      `Focus: ${input.focus}`,
      "Limites: reste dans ce perimetre, ne lance pas d'autres sous-agents, ne modifie rien sauf demande explicite.",
      `Sortie attendue: ${input.output}. Reponds en francais, concis et verifiable.`,
    ].join("\n"),
    prompt: [
      `Mission: ${input.focus}.`,
      "",
      "Contexte utilisateur:",
      input.text,
      "",
      `Retour attendu: ${input.output}.`,
    ].join("\n"),
  }
}
