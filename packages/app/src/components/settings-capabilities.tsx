import {
  For,
  Match,
  Show,
  Switch as SolidSwitch,
  createEffect,
  createMemo,
  createSignal,
  type Component,
  type JSX,
} from "solid-js"
import type { Agent, AgentConfig, Config } from "@sorycode-ai/sdk/v2/client"
import { Button } from "@sorycode-ai/ui/button"
import { Icon, type IconProps } from "@sorycode-ai/ui/icon"
import { Markdown } from "@sorycode-ai/ui/markdown"
import { Select } from "@sorycode-ai/ui/select"
import { Switch } from "@sorycode-ai/ui/switch"
import { TextField } from "@sorycode-ai/ui/text-field"
import { showToast } from "@sorycode-ai/ui/toast"
import { useLanguage } from "@/context/language"
import { useGlobalSync } from "@/context/global-sync"
import { useGlobalSDK } from "@/context/global-sdk"
import { useServer } from "@/context/server"
import { useSettings } from "@/context/settings"
import { useProviders } from "@/hooks/use-providers"
import { useParams } from "@solidjs/router"
import { decode64 } from "@/utils/base64"
import { authTokenFromCredentials } from "@/utils/server"
import { terminalWebSocketURL } from "@/utils/terminal-websocket-url"
import { SettingsList } from "./settings-list"

type CapabilityTone = "ready" | "configured" | "cli" | "planned"

type CapabilityItem = {
  title: string
  description: string
  status: string
  tone: CapabilityTone
  icon: IconProps["name"]
  command?: string
}

type CapabilitySection = {
  title: string
  description: string
  items: CapabilityItem[]
}

type AgentPanel = "overview" | "files" | "tools" | "skills" | "channels" | "cron"
type MemoryFileKey = "AGENTS.md" | "USER.md" | "IDENTITY.md" | "TOOLS.md" | "SOUL.md"
type AutomationPanel = "commands" | "hooks" | "bindings" | "cron" | "plugins" | "talk" | "audio"

type ToolAccess = {
  name: string
  group: string
  enabled: boolean
}

type AutomationItem = {
  id: string
  title: string
  description: string
  enabled: boolean
}

type ConnectedProviderOption = {
  id: string
  name: string
  modelCount: number
}

type ConnectedModelOption = {
  id: string
  providerID: string
  providerName: string
  modelID: string
  modelName: string
}

const agentPanels: { id: AgentPanel; label: string }[] = [
  { id: "overview", label: "Aperçu" },
  { id: "files", label: "Fichiers" },
  { id: "tools", label: "Outils" },
  { id: "skills", label: "Compétences" },
  { id: "channels", label: "Canaux" },
  { id: "cron", label: "Tâches cron" },
]

const automationPanels: { id: AutomationPanel; label: string }[] = [
  { id: "commands", label: "Commandes" },
  { id: "hooks", label: "Crochets" },
  { id: "bindings", label: "Reliures" },
  { id: "cron", label: "Cron" },
  { id: "plugins", label: "Plugins" },
  { id: "talk", label: "Talk" },
  { id: "audio", label: "Audio" },
]

const memoryFileOptions: MemoryFileKey[] = ["AGENTS.md", "USER.md", "IDENTITY.md", "TOOLS.md", "SOUL.md"]

const memoryTemplates: Record<MemoryFileKey, string> = {
  "AGENTS.md": `# AGENTS.md - Espace de travail SoryCode

Ce fichier guide les agents pour ce projet.

## Règles de travail

- Comprendre le projet avant de modifier.
- Utiliser les outils disponibles avec prudence.
- Garder les changements cohérents avec l'architecture existante.

## En rapport

- Modèle AGENTS.md
- Agents par défaut`,
  "USER.md": `# USER.md - Profil utilisateur

Ce fichier décrit les préférences de l'utilisateur.

- Langue: français
- Style: direct, technique, pragmatique
- Priorité: robustesse du projet et cohérence des agents

## En rapport

- Mémoire utilisateur`,
  "IDENTITY.md": `# IDENTITY.md - Identité de l'agent

Décrit la personnalité et les limites de l'agent actif.

- Nom: SoryCode
- Rôle: assistant de développement autonome
- Objectif: étudier, coder, vérifier, expliquer

## En rapport

- Modèle d'identité`,
  "TOOLS.md": `# TOOLS.md - Notes d'utilisation des outils

Décrit les conventions locales pour les outils.

- Shell: utiliser les commandes nécessaires sans sortir du projet.
- Lecture: lire les fichiers avant de modifier.
- Tests: lancer les validations du paquet concerné.

## En rapport

- Modèle TOOLS.md`,
  "SOUL.md": `# SOUL.md - Mémoire de comportement

Ce fichier porte les préférences longues de l'assistant.

SoryCode doit pouvoir gérer lui-même ses fichiers de mémoire quand l'utilisateur le demande,
mais l'utilisateur doit aussi pouvoir les inspecter et les modifier manuellement.

## En rapport

- Modèle SOUL.md
- Guide de personnalité`,
}

const defaultTools: ToolAccess[] = [
  { name: "Read", group: "Fichiers", enabled: true },
  { name: "Write", group: "Fichiers", enabled: true },
  { name: "Edit", group: "Fichiers", enabled: true },
  { name: "Apply Patch", group: "Fichiers", enabled: true },
  { name: "Bash", group: "Exécution", enabled: true },
  { name: "Grep", group: "Recherche", enabled: true },
  { name: "Glob", group: "Recherche", enabled: true },
  { name: "Task", group: "Agents", enabled: true },
  { name: "Todo", group: "Planification", enabled: true },
  { name: "WebFetch", group: "Réseau", enabled: false },
  { name: "MCP", group: "Nœuds", enabled: true },
]

const defaultAutomation: Record<AutomationPanel, AutomationItem[]> = {
  commands: [
    {
      id: "cmd-test",
      title: "Validation paquet",
      description: "Exécute les validations depuis le paquet concerné.",
      enabled: true,
    },
    {
      id: "cmd-build",
      title: "Build desktop",
      description: "Prépare un build contrôlé sans modifier les paramètres système.",
      enabled: true,
    },
  ],
  hooks: [
    {
      id: "hook-before-edit",
      title: "Avant modification",
      description: "Relire le fichier ciblé et vérifier les changements locaux.",
      enabled: true,
    },
    {
      id: "hook-after-edit",
      title: "Après modification",
      description: "Lancer typecheck/build quand le changement touche l'interface.",
      enabled: true,
    },
  ],
  bindings: [
    {
      id: "bind-subagents",
      title: "Sous-agents",
      description: "Ouvrir le panneau des agents sans mélanger les sessions enfants.",
      enabled: true,
    },
  ],
  cron: [
    {
      id: "cron-memory",
      title: "Synthèse mémoire",
      description: "Préparer une tâche planifiée de résumé de projet.",
      enabled: false,
    },
  ],
  plugins: [
    {
      id: "plugin-mcp",
      title: "Plugins MCP",
      description: "Brancher les fournisseurs d'outils externes activés.",
      enabled: true,
    },
  ],
  talk: [
    {
      id: "talk-session",
      title: "Talk session",
      description: "Préparer l'entrée conversationnelle en direct.",
      enabled: false,
    },
  ],
  audio: [
    {
      id: "audio-feedback",
      title: "Retour audio",
      description: "Contrôler les sons de fin de tâche et d'erreur.",
      enabled: true,
    },
  ],
}

const toolPermissionKey: Record<string, string> = {
  Read: "read",
  Write: "edit",
  Edit: "edit",
  "Apply Patch": "edit",
  Bash: "bash",
  Grep: "grep",
  Glob: "glob",
  Task: "task",
  Todo: "todowrite",
  WebFetch: "webfetch",
  MCP: "mcp",
}

function configToolEnabled(agent: AgentConfig | undefined, tool: ToolAccess) {
  const key = toolPermissionKey[tool.name]
  if (!key) return tool.enabled
  const permission = agent?.permission
  if (typeof permission === "string") return permission !== "deny"
  const value = permission?.[key as keyof Exclude<AgentConfig["permission"], string>]
  if (typeof value === "string") return value !== "deny"
  return tool.enabled
}

function toolsFromAgentConfig(agent: AgentConfig | undefined) {
  return defaultTools.map((tool) => ({ ...tool, enabled: configToolEnabled(agent, tool) }))
}

function permissionFromTools(tools: ToolAccess[]): AgentConfig["permission"] {
  return tools.reduce<Exclude<AgentConfig["permission"], string>>((result, tool) => {
    const key = toolPermissionKey[tool.name]
    if (!key) return result
    return { ...result, [key]: tool.enabled ? "allow" : "deny" }
  }, {})
}

function modelFromAgentConfig(agent: AgentConfig | undefined, fallback: string | undefined) {
  return agent?.model ?? fallback ?? "default"
}

function providerIDFromModel(model: string) {
  const separator = model.indexOf("/")
  if (separator === -1) return ""
  return model.slice(0, separator)
}

function promptFromAgentConfig(agent: AgentConfig | undefined, name: string) {
  return agent?.prompt ?? memoryTemplates[name === "general" ? "AGENTS.md" : "IDENTITY.md"]
}

function mergeAgentConfig(input: {
  config: Config
  agentName: string
  model: string
  prompt: string
  tools: ToolAccess[]
}) {
  const current = input.config.agent?.[input.agentName] ?? {}
  return {
    ...input.config,
    model: input.model === "default" ? input.config.model : input.model,
    default_agent: input.agentName,
    instructions: Array.from(new Set([...(input.config.instructions ?? []), "AGENTS.md"])),
    agent: {
      ...(input.config.agent ?? {}),
      [input.agentName]: {
        ...current,
        model: input.model === "default" ? current.model : input.model,
        prompt: input.prompt,
        permission: permissionFromTools(input.tools),
      },
    },
  } satisfies Config
}

const statusClasses: Record<CapabilityTone, string> = {
  ready: "border-border-info bg-info/10 text-text-info",
  configured: "border-border-success bg-success/10 text-text-success",
  cli: "border-border-warning bg-warning/10 text-text-warning",
  planned: "border-border-weak-base bg-background-panel text-text-weak",
}

function copyCommand(command: string, label: string) {
  void navigator.clipboard
    ?.writeText(command)
    .then(() => {
      showToast({ variant: "success", icon: "circle-check", title: label, description: command })
    })
    .catch(() => {
      showToast({ title: label, description: command })
    })
}

const CapabilityPage: Component<{
  title: string
  description: string
  sections: CapabilitySection[]
}> = (props) => {
  const language = useLanguage()
  const [query, setQuery] = createSignal("")
  const visibleSections = createMemo(() => {
    const needle = query().trim().toLowerCase()
    if (!needle) return props.sections
    return props.sections
      .map((section) => ({
        ...section,
        items: section.items.filter((item) =>
          `${item.title} ${item.description} ${item.status} ${item.command ?? ""}`.toLowerCase().includes(needle),
        ),
      }))
      .filter((section) => section.items.length > 0)
  })

  return (
    <div class="flex h-full flex-col overflow-y-auto no-scrollbar px-4 pb-10 sm:px-10 sm:pb-10">
      <div class="sticky top-0 z-10 bg-[linear-gradient(to_bottom,var(--surface-stronger-non-alpha)_calc(100%_-_24px),transparent)]">
        <div class="flex flex-col gap-4 pt-6 pb-8">
          <div class="flex flex-col gap-1">
            <h2 class="text-16-medium text-text-strong">{props.title}</h2>
            <p class="text-12-regular text-text-weak">{props.description}</p>
          </div>
          <div class="flex flex-wrap items-center gap-3">
            <label class="relative flex min-w-0 flex-1 items-center">
              <span class="sr-only">{language.t("settings.capabilities.search")}</span>
              <input
                class="h-9 w-full rounded-md border border-border-weak-base bg-background-panel px-3 text-13-regular text-text-strong outline-none transition-[border-color,box-shadow] placeholder:text-text-weak focus:border-border-strong-base focus:shadow-xs-border"
                value={query()}
                placeholder={language.t("settings.capabilities.search.placeholder")}
                onInput={(event) => setQuery(event.currentTarget.value)}
              />
            </label>
            <span class="rounded-full border border-border-weak-base bg-background-panel px-2.5 py-1 text-11-medium text-text-weak">
              {language.t("settings.capabilities.noChanges")}
            </span>
          </div>
        </div>
      </div>

      <div class="flex w-full max-w-[860px] flex-col gap-8">
        <For each={visibleSections()}>
          {(section) => (
            <div class="flex flex-col gap-1">
              <div class="flex flex-col gap-0.5 pb-2">
                <h3 class="text-14-medium text-text-strong">{section.title}</h3>
                <p class="text-12-regular text-text-weak">{section.description}</p>
              </div>
              <SettingsList>
                <For each={section.items}>
                  {(item) => (
                    <div class="flex flex-wrap items-center justify-between gap-4 py-3 border-b border-border-weak-base last:border-none">
                      <div class="flex min-w-0 flex-1 items-start gap-3">
                        <div class="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-md border border-border-weak-base bg-background-panel text-icon-weak">
                          <Icon name={item.icon} size="small" />
                        </div>
                        <div class="flex min-w-0 flex-col gap-1">
                          <div class="flex flex-wrap items-center gap-2">
                            <span class="text-14-medium text-text-strong">{item.title}</span>
                            <span class={`rounded-full border px-2 py-0.5 text-11-medium ${statusClasses[item.tone]}`}>
                              {item.status}
                            </span>
                          </div>
                          <span class="text-12-regular text-text-weak">{item.description}</span>
                          <Show when={item.command}>
                            {(command) => <code class="text-11-regular text-text-weak">{command()}</code>}
                          </Show>
                        </div>
                      </div>
                      <Show when={item.command}>
                        {(command) => (
                          <Button
                            size="large"
                            variant="ghost"
                            icon="copy"
                            onClick={() => copyCommand(command(), language.t("settings.capabilities.commandCopied"))}
                          >
                            {language.t("settings.capabilities.copy")}
                          </Button>
                        )}
                      </Show>
                    </div>
                  )}
                </For>
              </SettingsList>
            </div>
          )}
        </For>
        <Show when={visibleSections().length === 0}>
          <div class="rounded-lg border border-border-weak-base bg-background-panel p-6 text-13-regular text-text-weak">
            {language.t("settings.capabilities.noMatches")}
          </div>
        </Show>
      </div>
    </div>
  )
}

const SettingsPanelShell: Component<{
  title: string
  description: string
  dirty: boolean
  loading: boolean
  onReload: () => void
  onSave: () => void
  children: JSX.Element
}> = (props) => (
  <div class="flex h-full flex-col overflow-y-auto no-scrollbar px-4 pb-10 sm:px-10 sm:pb-10">
    <div class="sticky top-0 z-10 bg-[linear-gradient(to_bottom,var(--surface-stronger-non-alpha)_calc(100%_-_24px),transparent)]">
      <div class="flex flex-col gap-4 pt-6 pb-8">
        <div class="flex flex-wrap items-start justify-between gap-3">
          <div class="flex min-w-0 flex-col gap-1">
            <h2 class="text-16-medium text-text-strong">{props.title}</h2>
            <p class="text-12-regular text-text-weak">{props.description}</p>
          </div>
          <div class="flex flex-wrap items-center gap-2">
            <span
              class={`rounded-full border px-2.5 py-1 text-11-medium ${
                props.dirty
                  ? "border-border-warning bg-warning/10 text-text-warning"
                  : "border-border-weak-base bg-background-panel text-text-weak"
              }`}
            >
              {props.dirty ? "Mise à jour" : "Aucun changement"}
            </span>
            <Button size="small" variant="ghost" disabled={props.loading} onClick={props.onReload}>
              {props.loading ? "Chargement..." : "Recharger"}
            </Button>
            <Button size="small" variant="primary" icon="check" disabled={!props.dirty} onClick={props.onSave}>
              Sauvegarder
            </Button>
          </div>
        </div>
      </div>
    </div>
    <div class="flex w-full max-w-[960px] flex-col gap-5">{props.children}</div>
  </div>
)

const SegmentedTabs: Component<{
  tabs: { id: string; label: string; count?: number }[]
  active: string
  onSelect: (id: string) => void
}> = (props) => (
  <div class="flex min-w-0 flex-wrap gap-1 border-b border-border-weak-base pb-2">
    <For each={props.tabs}>
      {(tab) => (
        <button
          type="button"
          class={`rounded-md border px-3 py-2 text-12-medium transition-colors ${
            props.active === tab.id
              ? "border-border-danger bg-danger/10 text-text-danger"
              : "border-transparent text-text-weak hover:bg-surface-interactive-hover hover:text-text-strong"
          }`}
          onClick={() => props.onSelect(tab.id)}
        >
          {tab.label}
          <Show when={tab.count !== undefined}>
            <span class="ml-1 text-11-regular text-text-weak">{tab.count}</span>
          </Show>
        </button>
      )}
    </For>
  </div>
)

const StatGrid: Component<{ items: { label: string; value: string }[] }> = (props) => (
  <div class="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
    <For each={props.items}>
      {(item) => (
        <div class="rounded-lg border border-border-weak-base bg-background-panel p-3">
          <div class="text-11-medium uppercase text-text-weak">{item.label}</div>
          <div class="pt-1 text-15-medium text-text-strong">{item.value}</div>
        </div>
      )}
    </For>
  </div>
)

const ActionCard: Component<{
  title: string
  description: string
  children?: JSX.Element
}> = (props) => (
  <div class="rounded-lg border border-border-weak-base bg-surface-base p-4">
    <div class="flex flex-col gap-1 pb-4">
      <h3 class="text-14-medium text-text-strong">{props.title}</h3>
      <p class="text-12-regular text-text-weak">{props.description}</p>
    </div>
    {props.children}
  </div>
)

const MarkdownWorkbench: Component<{
  file: MemoryFileKey
  content: string
  onContent: (content: string) => void
}> = (props) => {
  const [mode, setMode] = createSignal<"preview" | "edit">("preview")
  const wordCount = createMemo(() => props.content.trim().split(/\s+/).filter(Boolean).length)
  const lineCount = createMemo(() => props.content.split("\n").length)
  const byteCount = createMemo(() => new Blob([props.content]).size)

  return (
    <ActionCard title={props.file} description="Aperçu et édition préparatoire des fichiers md utilisés par SoryCode.">
      <div class="flex flex-col gap-4">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div class="flex flex-wrap gap-2">
            <span class="rounded-full border border-border-info bg-info/10 px-2.5 py-1 text-11-medium text-text-info">
              Aperçu enregistré
            </span>
            <span class="rounded-full border border-border-weak-base bg-background-panel px-2.5 py-1 text-11-medium text-text-weak">
              {Math.max(1, Math.ceil(wordCount() / 180))} min de lecture
            </span>
            <span class="rounded-full border border-border-weak-base bg-background-panel px-2.5 py-1 text-11-medium text-text-weak">
              {wordCount()} mots
            </span>
            <span class="rounded-full border border-border-weak-base bg-background-panel px-2.5 py-1 text-11-medium text-text-weak">
              {lineCount()} lignes
            </span>
            <span class="rounded-full border border-border-weak-base bg-background-panel px-2.5 py-1 text-11-medium text-text-weak">
              {byteCount()} B
            </span>
          </div>
          <div class="flex gap-2">
            <Button
              size="small"
              variant={mode() === "preview" ? "primary" : "secondary"}
              icon="eye"
              onClick={() => setMode("preview")}
            >
              Aperçu
            </Button>
            <Button
              size="small"
              variant={mode() === "edit" ? "primary" : "secondary"}
              icon="edit"
              onClick={() => setMode("edit")}
            >
              Modifier
            </Button>
          </div>
        </div>
        <Show
          when={mode() === "preview"}
          fallback={
            <TextField
              multiline
              value={props.content}
              onChange={props.onContent}
              label={`Modifier ${props.file}`}
              class="min-h-[340px] font-mono text-12-regular"
            />
          }
        >
          <div class="max-h-[420px] overflow-y-auto rounded-xl border border-border-weak-base bg-background-panel p-6">
            <Markdown text={props.content} cacheKey={`settings-memory-${props.file}`} />
          </div>
        </Show>
      </div>
    </ActionCard>
  )
}

const AgentWorkspaceSettings: Component = () => {
  const language = useLanguage()
  const providers = useProviders()
  const params = useParams()
  const globalSDK = useGlobalSDK()
  const globalSync = useGlobalSync()
  const dir = createMemo(() => decode64(params.dir))
  const activeStore = createMemo(() => {
    const directory = dir()
    if (!directory) return globalSync.data
    return globalSync.child(directory, { bootstrap: false })[0]
  })
  const activeConfig = createMemo(() => activeStore().config)
  const activeAgents = createMemo<Agent[]>(() => {
    const directory = dir()
    if (!directory) return []
    return globalSync.child(directory, { bootstrap: false })[0].agent
  })
  const [panel, setPanel] = createSignal<AgentPanel>("overview")
  const [agent, setAgent] = createSignal("general")
  const [model, setModel] = createSignal("default")
  const [providerID, setProviderID] = createSignal("")
  const [fallbacks, setFallbacks] = createSignal("")
  const [loading, setLoading] = createSignal(false)
  const [saved, setSaved] = createSignal(true)
  const [activeFile, setActiveFile] = createSignal<MemoryFileKey>("AGENTS.md")
  const [memoryDrafts, setMemoryDrafts] = createSignal<Record<MemoryFileKey, string>>(memoryTemplates)
  const [tools, setTools] = createSignal(defaultTools)
  const [skillFilter, setSkillFilter] = createSignal("")
  const [agentManagedMemory, setAgentManagedMemory] = createSignal(true)
  const agentOptions = createMemo(() => {
    const fromRuntime = activeAgents()
      .filter((item) => !item.hidden)
      .map((item) => item.name)
    const fromConfig = Object.keys(activeConfig().agent ?? {})
    return Array.from(new Set([...fromRuntime, ...fromConfig, "general", "explore", "code-reviewer", "build", "custom"]))
  })
  const selectedConfigAgent = createMemo(() => activeConfig().agent?.[agent()])
  const providerOptions = createMemo<ConnectedProviderOption[]>(() =>
    providers.connected().map((provider) => ({
      id: provider.id,
      name: provider.name,
      modelCount: Object.keys(provider.models ?? {}).length,
    })),
  )
  const modelOptions = createMemo<ConnectedModelOption[]>(() =>
    providers
      .connected()
      .flatMap((provider) =>
        Object.entries(provider.models ?? {}).map(([modelID, providerModel]) => ({
          id: `${provider.id}/${modelID}`,
          providerID: provider.id,
          providerName: provider.name,
          modelID,
          modelName: providerModel.name,
        })),
      ),
  )
  const selectedProvider = createMemo(() => providerOptions().find((provider) => provider.id === providerID()))
  const selectedProviderModels = createMemo(() => modelOptions().filter((item) => item.providerID === providerID()))
  const selectedModel = createMemo(() => modelOptions().find((item) => item.id === model()))
  const visibleSkills = createMemo(() =>
    ["repo-explorer", "code-reviewer", "frontend-polish", "memory-curator", "subagent-orchestrator"].filter((skill) =>
      skill.toLowerCase().includes(skillFilter().trim().toLowerCase()),
    ),
  )
  const enabledTools = createMemo(() => tools().filter((tool) => tool.enabled).length)
  const markDirty = () => setSaved(false)
  const combinedPrompt = () =>
    memoryFileOptions.map((file) => `<!-- ${file} -->\n${memoryDrafts()[file].trim()}`).join("\n\n")

  createEffect(() => {
    if (!saved()) return
    const selected = selectedConfigAgent()
    const nextModel = modelFromAgentConfig(selected, activeConfig().model)
    setModel(nextModel)
    setProviderID(providerIDFromModel(nextModel) || providerOptions()[0]?.id || "")
    setTools(toolsFromAgentConfig(selected))
    setMemoryDrafts((drafts) => ({
      ...drafts,
      "AGENTS.md": promptFromAgentConfig(selected, agent()),
    }))
  })

  const refresh = () => {
    setLoading(true)
    const directory = dir()
    const request = directory ? globalSDK.createClient({ directory, throwOnError: true }).config.get() : globalSDK.client.global.config.get()
    void request
      .then(() => {
        showToast({ variant: "success", icon: "circle-check", title: "Configuration rechargée" })
      })
      .catch((err: unknown) => {
        showToast({ variant: "error", title: "Rechargement impossible", description: err instanceof Error ? err.message : String(err) })
      })
      .finally(() => setLoading(false))
  }
  const save = () => {
    setLoading(true)
    const next = mergeAgentConfig({
      config: activeConfig(),
      agentName: agent(),
      model: model(),
      prompt: agentManagedMemory() ? combinedPrompt() : memoryDrafts()[activeFile()],
      tools: tools(),
    })
    const directory = dir()
    const request = directory
      ? globalSDK.createClient({ directory, throwOnError: true }).config.update({ config: next })
      : globalSync.updateConfig(next)
    void request
      .then(() => {
        setSaved(true)
        showToast({
          variant: "success",
          icon: "circle-check",
          title: "Agent sauvegardé",
          description: directory ? "Configuration du projet mise à jour." : "Configuration globale mise à jour.",
        })
      })
      .catch((err: unknown) => {
        showToast({ variant: "error", title: "Sauvegarde impossible", description: err instanceof Error ? err.message : String(err) })
      })
      .finally(() => setLoading(false))
  }
  const setAllTools = (enabled: boolean) => {
    setTools((list) => list.map((tool) => ({ ...tool, enabled })))
    markDirty()
  }
  const setTool = (name: string, enabled: boolean) => {
    setTools((list) => list.map((tool) => (tool.name === name ? { ...tool, enabled } : tool)))
    markDirty()
  }

  return (
    <SettingsPanelShell
      title={language.t("settings.aiAgents.title")}
      description="Agents, fichiers md, accès aux outils, compétences, canaux et tâches cron."
      dirty={!saved()}
      loading={loading()}
      onReload={refresh}
      onSave={save}
    >
      <div class="flex flex-col gap-4">
        <div class="grid gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(220px,320px)]">
          <ActionCard title="Sélection de l'agent" description="Choisir l'agent et son modèle sans forcer le sidebar.">
            <div class="grid gap-3 lg:grid-cols-3">
              <Select
                options={agentOptions()}
                current={agent()}
                onSelect={(next) => {
                  setAgent(next ?? "general")
                  setSaved(true)
                }}
                size="large"
                variant="secondary"
              />
              <Select
                options={providerOptions()}
                current={selectedProvider()}
                value={(item) => item.id}
                label={(item) => `${item.name} · ${item.modelCount} modèles`}
                onSelect={(next) => {
                  setProviderID(next?.id ?? "")
                  setModel(modelOptions().find((item) => item.providerID === next?.id)?.id ?? "default")
                  markDirty()
                }}
                placeholder="Provider connecté"
                size="large"
                variant="secondary"
              />
              <Select
                options={selectedProviderModels()}
                current={selectedModel()}
                value={(item) => item.id}
                label={(item) => item.modelName}
                groupBy={(item) => item.providerName}
                onSelect={(next) => {
                  setModel(next?.id ?? "default")
                  markDirty()
                }}
                placeholder="Modèle connecté"
                size="large"
                variant="secondary"
              />
            </div>
            <Show when={providerOptions().length === 0}>
              <p class="pt-3 text-12-regular text-text-warning">
                Aucun provider connecté n'est disponible. Connecte un provider dans Fournisseurs pour choisir ses vrais
                modèles.
              </p>
            </Show>
            <div class="pt-3">
              <TextField
                value={fallbacks()}
                onChange={(value) => {
                  setFallbacks(value)
                  markDirty()
                }}
                label="Solutions de repli"
                placeholder="provider/model, provider/model"
              />
            </div>
          </ActionCard>
          <ActionCard title="Mode de gestion" description="Sory peut gérer lui-même ses md, ou laisser l'utilisateur les modifier.">
            <div class="flex items-center justify-between gap-4">
              <div class="flex flex-col gap-1">
                <span class="text-13-medium text-text-strong">Gestion automatique par Sory</span>
                <span class="text-12-regular text-text-weak">Si activé, Sory peut proposer/mettre à jour mémoire, skills et agents sur demande.</span>
              </div>
              <Switch
                checked={agentManagedMemory()}
                onChange={(checked) => {
                  setAgentManagedMemory(checked)
                  markDirty()
                }}
                hideLabel
              >
                Gestion automatique par Sory
              </Switch>
            </div>
          </ActionCard>
        </div>

        <SegmentedTabs
          tabs={agentPanels.map((tab) => ({
            ...tab,
            count:
              tab.id === "files"
                ? memoryFileOptions.length
                : tab.id === "tools"
                  ? tools().length
                  : tab.id === "skills"
                    ? visibleSkills().length
                    : undefined,
          }))}
          active={panel()}
          onSelect={(id) => setPanel(id as AgentPanel)}
        />

        <SolidSwitch>
          <Match when={panel() === "overview"}>
            <ActionCard title="Aperçu" description="Chemins, modèle, durée d'exécution et filtre de compétences.">
                <StatGrid
                  items={[
                    { label: "Agent", value: agent() },
                    { label: "Modèle principal", value: model() },
                    { label: "Outils actifs", value: `${enabledTools()} / ${tools().length}` },
                    { label: "Mémoire", value: agentManagedMemory() ? "Sory + utilisateur" : "Utilisateur" },
                    { label: "Scope", value: dir() ? "Projet" : "Global" },
                    { label: "Config", value: activeConfig().default_agent ? "branchée" : "défaut" },
                  ]}
                />
            </ActionCard>
          </Match>
          <Match when={panel() === "files"}>
            <div class="flex flex-col gap-4">
              <ActionCard title="Fichiers principaux" description="AGENTS, âme, outils, identité, utilisateur et mémoire.">
                <div class="flex flex-wrap items-center justify-between gap-3">
                  <Select
                    options={memoryFileOptions}
                    current={activeFile()}
                    onSelect={(next) => {
                      if (next) setActiveFile(next)
                    }}
                    size="large"
                    variant="secondary"
                  />
                  <div class="flex gap-2">
                    <Button
                      size="small"
                      variant="ghost"
                      onClick={() => {
                        setMemoryDrafts((drafts) => ({ ...drafts, [activeFile()]: memoryTemplates[activeFile()] }))
                        markDirty()
                      }}
                    >
                      Réinitialiser
                    </Button>
                    <Button size="small" variant="primary" icon="check" onClick={save}>
                      Économiser
                    </Button>
                  </div>
                </div>
              </ActionCard>
              <MarkdownWorkbench
                file={activeFile()}
                content={memoryDrafts()[activeFile()]}
                onContent={(content) => {
                  setMemoryDrafts((drafts) => ({ ...drafts, [activeFile()]: content }))
                  markDirty()
                }}
              />
            </div>
          </Match>
          <Match when={panel() === "tools"}>
            <ActionCard title="Accès aux outils" description={`Profil et paramètres par outil pour cet agent. ${enabledTools()}/${tools().length} activés.`}>
              <div class="flex flex-col gap-4">
                <div class="flex flex-wrap gap-2">
                  <Button size="small" variant="secondary" onClick={() => setAllTools(true)}>
                    Tout activer
                  </Button>
                  <Button size="small" variant="secondary" onClick={() => setAllTools(false)}>
                    Désactiver tout
                  </Button>
                  <Button size="small" variant="ghost" onClick={refresh}>
                    Recharger la configuration
                  </Button>
                  <Button size="small" variant="primary" icon="check" disabled={saved()} onClick={save}>
                    Sauvegarder
                  </Button>
                </div>
                <StatGrid
                  items={[
                    { label: "Profil", value: enabledTools() === tools().length ? "complet" : "personnalisé" },
                    { label: "Source", value: "settings" },
                    { label: "Activé", value: `${enabledTools()} / ${tools().length}` },
                    { label: "En direct", value: `${enabledTools()}` },
                  ]}
                />
                <div class="flex flex-wrap gap-2">
                  <For each={tools()}>
                    {(tool) => (
                      <button
                        type="button"
                        class={`rounded-full border px-3 py-2 text-12-medium transition-colors ${
                          tool.enabled
                            ? "border-border-danger bg-danger/10 text-text-danger"
                            : "border-border-weak-base bg-background-panel text-text-weak"
                        }`}
                        onClick={() => setTool(tool.name, !tool.enabled)}
                        title={tool.group}
                      >
                        {tool.name}
                        <span class="ml-1 text-11-regular text-text-weak">{tool.group}</span>
                      </button>
                    )}
                  </For>
                </div>
              </div>
            </ActionCard>
          </Match>
          <Match when={panel() === "skills"}>
            <ActionCard title="Compétences" description="Activer ou désactiver les skills visibles par l'agent.">
              <div class="flex flex-col gap-3">
                <TextField value={skillFilter()} onChange={setSkillFilter} label="Filtre de compétences" placeholder="Rechercher une compétence..." />
                <SettingsList>
                  <For each={visibleSkills()}>
                    {(skill) => (
                      <div class="flex flex-wrap items-center justify-between gap-3 border-b border-border-weak-base py-3 last:border-none">
                        <div class="flex flex-col gap-0.5">
                          <span class="text-14-medium text-text-strong">{skill}</span>
                          <span class="text-12-regular text-text-weak">Disponible pour {agent()}.</span>
                        </div>
                        <Switch checked onChange={markDirty} hideLabel>
                          {skill}
                        </Switch>
                      </div>
                    )}
                  </For>
                </SettingsList>
              </div>
            </ActionCard>
          </Match>
          <Match when={panel() === "channels"}>
            <ActionCard title="Canaux" description="Communications de session, messages et diffusion.">
              <div class="grid gap-3 sm:grid-cols-2">
                <TextField label="Canal principal" value="session:chat" onChange={markDirty} />
                <TextField label="Canal broadcast" value="workspace:events" onChange={markDirty} />
                <TextField label="Message système" value="Répondre en français et rester dans le projet." onChange={markDirty} />
                <TextField label="Canal outils" value="tools:events" onChange={markDirty} />
              </div>
            </ActionCard>
          </Match>
          <Match when={panel() === "cron"}>
            <ActionCard title="Tâches cron" description="Préparer les routines automatiques liées à l'agent.">
              <SettingsList>
                <For each={defaultAutomation.cron}>
                  {(job) => (
                    <div class="flex flex-wrap items-center justify-between gap-3 border-b border-border-weak-base py-3 last:border-none">
                      <div class="flex flex-col gap-0.5">
                        <span class="text-14-medium text-text-strong">{job.title}</span>
                        <span class="text-12-regular text-text-weak">{job.description}</span>
                      </div>
                      <Switch checked={job.enabled} onChange={markDirty} hideLabel>
                        {job.title}
                      </Switch>
                    </div>
                  )}
                </For>
              </SettingsList>
            </ActionCard>
          </Match>
        </SolidSwitch>
      </div>
    </SettingsPanelShell>
  )
}

const AutomationWorkspaceSettings: Component = () => {
  const language = useLanguage()
  const [panel, setPanel] = createSignal<AutomationPanel>("commands")
  const [loading, setLoading] = createSignal(false)
  const [saved, setSaved] = createSignal(true)
  const [items, setItems] = createSignal(defaultAutomation)
  const [draftCommand, setDraftCommand] = createSignal("bun typecheck")
  const [hookPattern, setHookPattern] = createSignal("avant modification: lire le fichier ciblé")
  const [talkPrompt, setTalkPrompt] = createSignal("Répondre en français et confirmer avant les actions risquées.")
  const activeItems = createMemo(() => items()[panel()])
  const markDirty = () => setSaved(false)
  const setItem = (id: string, enabled: boolean) => {
    setItems((state) => ({
      ...state,
      [panel()]: state[panel()].map((item) => (item.id === id ? { ...item, enabled } : item)),
    }))
    markDirty()
  }
  const refresh = () => {
    setLoading(true)
    setTimeout(() => {
      setLoading(false)
      showToast({ variant: "success", icon: "circle-check", title: "Automatisation rechargée" })
    }, 250)
  }
  const save = () => {
    setSaved(true)
    showToast({ variant: "success", icon: "circle-check", title: "Automatisation préparée" })
  }

  return (
    <SettingsPanelShell
      title={language.t("settings.automation.title")}
      description="Commandes, crochets, reliures, cron, plugins, Talk et Audio."
      dirty={!saved()}
      loading={loading()}
      onReload={refresh}
      onSave={save}
    >
      <div class="flex flex-col gap-4">
        <SegmentedTabs tabs={automationPanels} active={panel()} onSelect={(id) => setPanel(id as AutomationPanel)} />
        <div class="grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
          <ActionCard title={automationPanels.find((tab) => tab.id === panel())?.label ?? "Automatisation"} description="Contrôles modifiables comme dans OpenClaw, adaptés à SoryCode.">
            <div class="flex flex-col gap-4">
              <SettingsList>
                <For each={activeItems()}>
                  {(item) => (
                    <div class="flex flex-wrap items-center justify-between gap-3 border-b border-border-weak-base py-3 last:border-none">
                      <div class="flex flex-col gap-0.5">
                        <span class="text-14-medium text-text-strong">{item.title}</span>
                        <span class="text-12-regular text-text-weak">{item.description}</span>
                      </div>
                      <Switch checked={item.enabled} onChange={(checked) => setItem(item.id, checked)} hideLabel>
                        {item.title}
                      </Switch>
                    </div>
                  )}
                </For>
              </SettingsList>
              <SolidSwitch>
                <Match when={panel() === "commands"}>
                  <TextField value={draftCommand()} onChange={(value) => { setDraftCommand(value); markDirty() }} label="Commande" placeholder="bun typecheck" />
                </Match>
                <Match when={panel() === "hooks"}>
                  <TextField multiline value={hookPattern()} onChange={(value) => { setHookPattern(value); markDirty() }} label="Crochet" />
                </Match>
                <Match when={panel() === "talk"}>
                  <TextField multiline value={talkPrompt()} onChange={(value) => { setTalkPrompt(value); markDirty() }} label="Instruction Talk" />
                </Match>
                <Match when={panel() === "audio"}>
                  <div class="grid gap-3 sm:grid-cols-2">
                    <TextField label="Son succès" value="success" onChange={markDirty} />
                    <TextField label="Son erreur" value="error" onChange={markDirty} />
                  </div>
                </Match>
              </SolidSwitch>
            </div>
          </ActionCard>
          <ActionCard title="Résumé" description="État des réglages actifs.">
            <StatGrid
              items={[
                { label: "Section", value: panel() },
                { label: "Actifs", value: `${activeItems().filter((item) => item.enabled).length} / ${activeItems().length}` },
                { label: "Source", value: "Paramètres" },
                { label: "Statut", value: saved() ? "sauvé" : "modifié" },
              ]}
            />
            <div class="pt-4">
              <Button size="large" variant="primary" icon="check" disabled={saved()} onClick={save}>
                Appliquer
              </Button>
            </div>
          </ActionCard>
        </div>
      </div>
    </SettingsPanelShell>
  )
}

export const SettingsControl: Component = () => {
  const language = useLanguage()
  const globalSync = useGlobalSync()
  const server = useServer()
  const settings = useSettings()
  const params = useParams()
  const dir = createMemo(() => decode64(params.dir))
  const [query, setQuery] = createSignal("")
  const [usageCommand, setUsageCommand] = createSignal("sorycode stats")
  const [cronCommand, setCronCommand] = createSignal("sorycode run --help")
  const [activityFilter, setActivityFilter] = createSignal("tools agents sessions")
  const projectCount = () => globalSync.data.project.length
  const normalizedQuery = createMemo(() => query().trim().toLowerCase())
  const controlSearchItems = [
    "aperçu overview session statut terminal serveur",
    "activité outils agents timeline progression blocs",
    "tableau travail agents sous-agents delegation workboard",
    "instances projet runtime serveur",
    "gateway jeton token websocket pty url",
    "utilisation stats tokens modèles coûts outils",
    "cron tâches planifiées automation run",
  ]
  const activeDirectory = createMemo(() => dir() || globalSync.data.path.directory || "")
  const gatewayToken = createMemo(() => {
    const current = server.current
    if (!current?.http.password) return ""
    return authTokenFromCredentials({ username: current.http.username, password: current.http.password })
  })
  const gatewayTokenPreview = createMemo(() => {
    const token = gatewayToken()
    if (!token) return "Non requis pour ce serveur"
    return `${token.slice(0, 10)}...${token.slice(-6)}`
  })
  const websocketURL = createMemo(() => {
    const current = server.current
    if (!current) return ""
    return terminalWebSocketURL({
      url: current.http.url,
      id: "preview",
      directory: activeDirectory(),
      cursor: 0,
      sameOrigin: false,
      username: current.http.username,
      password: current.http.password,
      authToken: current.type === "http" ? current.authToken : false,
    })
      .toString()
      .replace("/pty/preview/connect", "/pty/{pty-id}/connect")
  })
  const visible = (name: string) => {
    const needle = normalizedQuery()
    if (!needle) return true
    return name.toLowerCase().includes(needle)
  }
  const hasVisibleControl = createMemo(() => controlSearchItems.some(visible))
  const copy = (command: string) => copyCommand(command, language.t("settings.capabilities.commandCopied"))
  const showApplied = (title: string, description: string) => {
    showToast({ variant: "success", icon: "circle-check", title, description })
  }

  return (
    <div class="flex h-full flex-col overflow-y-auto no-scrollbar px-4 pb-10 sm:px-10 sm:pb-10">
      <div class="sticky top-0 z-10 bg-[linear-gradient(to_bottom,var(--surface-stronger-non-alpha)_calc(100%_-_24px),transparent)]">
        <div class="flex flex-col gap-4 pt-6 pb-8">
          <div class="flex flex-col gap-1">
            <h2 class="text-16-medium text-text-strong">{language.t("settings.control.title")}</h2>
            <p class="text-12-regular text-text-weak">{language.t("settings.control.description")}</p>
          </div>
          <label class="relative flex min-w-0 flex-1 items-center">
            <span class="sr-only">{language.t("settings.capabilities.search")}</span>
            <input
              class="h-9 w-full rounded-md border border-border-weak-base bg-background-panel px-3 text-13-regular text-text-strong outline-none transition-[border-color,box-shadow] placeholder:text-text-weak focus:border-border-strong-base focus:shadow-xs-border"
              value={query()}
              placeholder={language.t("settings.capabilities.search.placeholder")}
              onInput={(event) => setQuery(event.currentTarget.value)}
            />
          </label>
        </div>
      </div>

      <div class="flex w-full max-w-[960px] flex-col gap-5">
        <div class="flex flex-col gap-0.5">
          <h3 class="text-14-medium text-text-strong">{language.t("settings.control.section.sessions")}</h3>
          <p class="text-12-regular text-text-weak">{language.t("settings.control.section.sessions.description")}</p>
        </div>

        <Show when={visible("aperçu overview session statut terminal serveur")}>
          <ActionCard
            title={language.t("settings.control.overview.title")}
            description="Contrôles rapides pour rendre visibles les fenêtres et boutons desktop sans modifier le sidebar."
          >
            <div class="flex flex-col gap-4">
              <StatGrid
                items={[
                  { label: "Projet", value: dir() || "Global" },
                  { label: "Instances", value: `${projectCount()}` },
                  { label: "Terminal", value: settings.general.showTerminal() ? "visible" : "masqué" },
                  { label: "Statut", value: settings.general.showStatus() ? "visible" : "masqué" },
                ]}
              />
              <SettingsList>
                <ControlSwitch
                  title="Bouton terminal"
                  description="Afficher le bouton PTY/terminal dans l'en-tête desktop."
                  checked={settings.general.showTerminal()}
                  onChange={(checked) => settings.general.setShowTerminal(checked)}
                />
                <ControlSwitch
                  title="Statut serveur"
                  description="Afficher l'état serveur/runtime dans l'en-tête desktop."
                  checked={settings.general.showStatus()}
                  onChange={(checked) => settings.general.setShowStatus(checked)}
                />
                <ControlSwitch
                  title="Recherche desktop"
                  description="Afficher le bouton de recherche quand la zone de session est réduite."
                  checked={settings.general.showSearch()}
                  onChange={(checked) => settings.general.setShowSearch(checked)}
                />
                <ControlSwitch
                  title="Navigation desktop"
                  description="Afficher les contrôles de navigation sans toucher au sidebar."
                  checked={settings.general.showNavigation()}
                  onChange={(checked) => settings.general.setShowNavigation(checked)}
                />
              </SettingsList>
              <div class="flex flex-wrap gap-2">
                <Button
                  size="small"
                  variant="primary"
                  icon="eye"
                  onClick={() => {
                    settings.general.setShowTerminal(true)
                    settings.general.setShowStatus(true)
                    settings.general.setShowSearch(true)
                    showApplied("Fenêtres visibles", "Terminal, statut et recherche desktop sont activés.")
                  }}
                >
                  Tout afficher
                </Button>
                <Button
                  size="small"
                  variant="secondary"
                  onClick={() => {
                    settings.general.setShowTerminal(false)
                    settings.general.setShowStatus(false)
                    settings.general.setShowSearch(false)
                    showApplied("Fenêtres allégées", "Terminal, statut et recherche desktop sont masqués.")
                  }}
                >
                  Alléger
                </Button>
              </div>
            </div>
          </ActionCard>
        </Show>

        <Show when={visible("activité outils agents timeline progression blocs")}>
          <ActionCard
            title={language.t("settings.control.activity.title")}
            description="Affichage live des outils, raisonnements, blocs shell/edit et progression de session."
          >
            <div class="flex flex-col gap-4">
              <TextField
                value={activityFilter()}
                onChange={setActivityFilter}
                label="Filtre d'activité"
                placeholder="tools agents sessions"
              />
              <SettingsList>
                <ControlSwitch
                  title="Barre de progression"
                  description="Afficher la progression de session quand SoryCode travaille."
                  checked={settings.general.showSessionProgressBar()}
                  onChange={(checked) => settings.general.setShowSessionProgressBar(checked)}
                />
                <ControlSwitch
                  title="Résumé de raisonnement"
                  description="Afficher les résumés de raisonnement quand le modèle les fournit."
                  checked={settings.general.showReasoningSummaries()}
                  onChange={(checked) => settings.general.setShowReasoningSummaries(checked)}
                />
                <ControlSwitch
                  title="Blocs shell développés"
                  description="Ouvrir les blocs de commandes par défaut dans les timelines."
                  checked={settings.general.shellToolPartsExpanded()}
                  onChange={(checked) => settings.general.setShellToolPartsExpanded(checked)}
                />
                <ControlSwitch
                  title="Blocs édition développés"
                  description="Ouvrir les blocs de modification de fichier par défaut."
                  checked={settings.general.editToolPartsExpanded()}
                  onChange={(checked) => settings.general.setEditToolPartsExpanded(checked)}
                />
              </SettingsList>
              <div class="flex flex-wrap gap-2">
                <Button
                  size="small"
                  variant="secondary"
                  onClick={() => {
                    settings.general.setShellToolPartsExpanded(true)
                    settings.general.setEditToolPartsExpanded(true)
                    showApplied("Blocs développés", "Les blocs shell et édition s'ouvriront par défaut.")
                  }}
                >
                  Développer les blocs
                </Button>
                <Button
                  size="small"
                  variant="ghost"
                  onClick={() => {
                    settings.general.setShellToolPartsExpanded(false)
                    settings.general.setEditToolPartsExpanded(false)
                    showApplied("Blocs compacts", "Les blocs shell et édition restent compacts.")
                  }}
                >
                  Compacter
                </Button>
              </div>
            </div>
          </ActionCard>
        </Show>

        <Show when={visible("tableau travail agents sous-agents delegation workboard")}>
          <ActionCard
            title={language.t("settings.control.workboard.title")}
            description="Préparer le travail délégué aux agents et garder les sessions enfants séparées."
          >
            <div class="flex flex-col gap-4">
              <SettingsList>
                <ControlSwitch
                  title="Panneau des sous-agents"
                  description="Afficher uniquement dans la session parent le panneau des sous-agents lancés."
                  checked={settings.general.showSubagentPanel()}
                  onChange={(checked) => settings.general.setShowSubagentPanel(checked)}
                />
                <ControlSwitch
                  title="Arborescence de fichiers"
                  description="Afficher l'arborescence quand le travail nécessite un passage fichier/session."
                  checked={settings.general.showFileTree()}
                  onChange={(checked) => settings.general.setShowFileTree(checked)}
                />
              </SettingsList>
              <div class="flex flex-wrap gap-2">
                <Button
                  size="small"
                  variant="primary"
                  icon="copy"
                  onClick={() =>
                    copy(
                      "Décompose cette mission en agents spécialisés, lance uniquement les agents nécessaires, puis synthétise leurs résultats sans mélanger les sessions enfants.",
                    )
                  }
                >
                  Copier prompt délégation
                </Button>
                <Button
                  size="small"
                  variant="secondary"
                  onClick={() => {
                    settings.general.setShowSubagentPanel(true)
                    settings.general.setShowFileTree(true)
                    showApplied("Tableau prêt", "Panneau sous-agents et fichiers sont visibles.")
                  }}
                >
                  Préparer tableau
                </Button>
              </div>
            </div>
          </ActionCard>
        </Show>

        <Show when={visible("instances projet runtime serveur")}>
          <ActionCard
            title={language.t("settings.control.instances.title")}
            description={language.t("settings.control.instances.description", { count: projectCount() })}
          >
            <div class="flex flex-col gap-4">
              <StatGrid
                items={[
                  { label: "Instances connues", value: `${projectCount()}` },
                  { label: "Scope actif", value: dir() ? "Projet" : "Global" },
                  { label: "Providers", value: `${globalSync.data.provider.connected.length}` },
                  { label: "Config", value: globalSync.data.config.default_agent ? "personnalisée" : "défaut" },
                ]}
              />
              <div class="flex flex-wrap gap-2">
                <Button size="small" variant="secondary" icon="copy" onClick={() => copy(dir() || globalSync.data.path.directory || "")}>
                  Copier chemin actif
                </Button>
                <Button
                  size="small"
                  variant="ghost"
                  onClick={() => showApplied("Instance vérifiée", `${projectCount()} instance(s) connues par le runtime.`)}
                >
                  Vérifier
                </Button>
              </div>
            </div>
          </ActionCard>
        </Show>

        <Show when={visible("gateway jeton token websocket pty url")}>
          <ActionCard
            title="Gateway & WebSocket"
            description="Jeton d'accès gateway et modèle d'URL websocket utilisé par le terminal PTY."
          >
            <div class="flex flex-col gap-4">
              <StatGrid
                items={[
                  { label: "Serveur", value: server.name || server.current?.http.url || "indisponible" },
                  { label: "Santé", value: server.healthy() === false ? "hors ligne" : "actif" },
                  { label: "Authentification", value: gatewayToken() ? "auth_token" : "non requise" },
                  { label: "Transport", value: websocketURL().startsWith("wss:") ? "wss" : "ws" },
                ]}
              />
              <div class="grid gap-3 lg:grid-cols-[minmax(0,1fr)_auto]">
                <TextField label="Jeton gateway" value={gatewayTokenPreview()} onChange={() => undefined} />
                <div class="flex items-end">
                  <Button
                    size="large"
                    variant="secondary"
                    icon="copy"
                    disabled={!gatewayToken()}
                    onClick={() => copy(gatewayToken())}
                  >
                    Copier jeton
                  </Button>
                </div>
              </div>
              <div class="grid gap-3 lg:grid-cols-[minmax(0,1fr)_auto]">
                <TextField label="URL WebSocket PTY" value={websocketURL()} onChange={() => undefined} />
                <div class="flex items-end">
                  <Button size="large" variant="primary" icon="copy" disabled={!websocketURL()} onClick={() => copy(websocketURL())}>
                    Copier URL
                  </Button>
                </div>
              </div>
              <p class="text-12-regular text-text-weak">
                L'URL contient <code>{"{pty-id}"}</code> comme emplacement du vrai terminal. En exécution réelle,
                SoryCode préfère un ticket PTY court quand il est disponible, puis utilise <code>auth_token</code> pour
                les connexions authentifiées.
              </p>
            </div>
          </ActionCard>
        </Show>

        <Show when={visible("utilisation stats tokens modèles coûts outils")}>
          <ActionCard
            title={language.t("settings.control.usage.title")}
            description="Préparer et copier la commande d'inspection d'utilisation des modèles, tokens, coûts et outils."
          >
            <div class="flex flex-col gap-3">
              <TextField value={usageCommand()} onChange={setUsageCommand} label="Commande utilisation" />
              <div class="flex flex-wrap gap-2">
                <Button size="small" variant="primary" icon="copy" onClick={() => copy(usageCommand())}>
                  Copier
                </Button>
                <Button
                  size="small"
                  variant="secondary"
                  onClick={() => showApplied("Commande prête", "Colle cette commande dans un terminal pour inspecter l'utilisation.")}
                >
                  Préparer
                </Button>
              </div>
            </div>
          </ActionCard>
        </Show>

        <Show when={visible("cron tâches planifiées automation run")}>
          <ActionCard
            title={language.t("settings.control.cron.title")}
            description="Préparer les commandes récurrentes sans promettre un cron desktop qui n'existe pas encore."
          >
            <div class="flex flex-col gap-3">
              <TextField value={cronCommand()} onChange={setCronCommand} label="Commande cron/run" />
              <div class="grid gap-3 sm:grid-cols-2">
                <TextField label="Expression cron" value="0 9 * * 1-5" onChange={() => undefined} />
                <TextField label="Nom de tâche" value="resume-projet" onChange={() => undefined} />
              </div>
              <div class="flex flex-wrap gap-2">
                <Button size="small" variant="primary" icon="copy" onClick={() => copy(cronCommand())}>
                  Copier
                </Button>
                <Button
                  size="small"
                  variant="secondary"
                  onClick={() => showApplied("Tâche préparée", "La commande est prête; l'exécution planifiée reste à brancher au runtime.")}
                >
                  Appliquer
                </Button>
              </div>
            </div>
          </ActionCard>
        </Show>

        <Show when={!hasVisibleControl()}>
          <div class="rounded-lg border border-border-weak-base bg-background-panel p-6 text-13-regular text-text-weak">
            {language.t("settings.capabilities.noMatches")}
          </div>
        </Show>
      </div>
    </div>
  )
}

const ControlSwitch: Component<{
  title: string
  description: string
  checked: boolean
  onChange: (checked: boolean) => void
}> = (props) => (
  <div class="flex flex-wrap items-center justify-between gap-3 border-b border-border-weak-base py-3 last:border-none">
    <div class="flex min-w-0 flex-col gap-0.5">
      <span class="text-14-medium text-text-strong">{props.title}</span>
      <span class="text-12-regular text-text-weak">{props.description}</span>
    </div>
    <Switch checked={props.checked} onChange={props.onChange} hideLabel>
      {props.title}
    </Switch>
  </div>
)

export const SettingsAutomation: Component = () => {
  return <AutomationWorkspaceSettings />
}

export const SettingsAIAgents: Component = () => {
  return <AgentWorkspaceSettings />
}

export const SettingsInfrastructure: Component = () => {
  const language = useLanguage()
  const sections = createMemo<CapabilitySection[]>(() => [
    {
      title: language.t("settings.infrastructure.section.runtime"),
      description: language.t("settings.infrastructure.section.runtime.description"),
      items: [
        {
          title: language.t("settings.infrastructure.server.title"),
          description: language.t("settings.infrastructure.server.description"),
          status: language.t("settings.capabilities.configured"),
          tone: "configured",
          icon: "server",
        },
        {
          title: language.t("settings.infrastructure.mcp.title"),
          description: language.t("settings.infrastructure.mcp.description"),
          status: language.t("settings.capabilities.ready"),
          tone: "ready",
          icon: "mcp",
          command: "sorycode mcp --help",
        },
        {
          title: language.t("settings.infrastructure.web.title"),
          description: language.t("settings.infrastructure.web.description"),
          status: language.t("settings.capabilities.ready"),
          tone: "ready",
          icon: "link",
          command: "sorycode serve --help",
        },
      ],
    },
  ])

  return (
    <CapabilityPage
      title={language.t("settings.infrastructure.title")}
      description={language.t("settings.infrastructure.description")}
      sections={sections()}
    />
  )
}

export const SettingsDebugLogs: Component = () => {
  const language = useLanguage()
  const sections = createMemo<CapabilitySection[]>(() => [
    {
      title: language.t("settings.debugLogs.section.diagnostics"),
      description: language.t("settings.debugLogs.section.diagnostics.description"),
      items: [
        {
          title: language.t("settings.debugLogs.debug.title"),
          description: language.t("settings.debugLogs.debug.description"),
          status: language.t("settings.capabilities.ready"),
          tone: "ready",
          icon: "warning",
          command: "sorycode debug --help",
        },
        {
          title: language.t("settings.debugLogs.logs.title"),
          description: language.t("settings.debugLogs.logs.description"),
          status: language.t("settings.capabilities.cli"),
          tone: "cli",
          icon: "code-lines",
          command: "sorycode --print-logs",
        },
        {
          title: language.t("settings.debugLogs.snapshots.title"),
          description: language.t("settings.debugLogs.snapshots.description"),
          status: language.t("settings.capabilities.ready"),
          tone: "ready",
          icon: "archive",
          command: "sorycode debug snapshot",
        },
      ],
    },
  ])

  return (
    <CapabilityPage
      title={language.t("settings.debugLogs.title")}
      description={language.t("settings.debugLogs.description")}
      sections={sections()}
    />
  )
}
