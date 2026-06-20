import { Config, ConfigProvider, Context, Effect, Layer } from "effect"
import { ConfigService } from "@/effect/config-service"

const bool = (name: string) => Config.boolean(name).pipe(Config.withDefault(false))
const positiveInteger = (name: string) =>
  Config.number(name).pipe(
    Config.map((value) => (Number.isInteger(value) && value > 0 ? value : undefined)),
    Config.orElse(() => Config.succeed(undefined)),
  )
const experimental = bool("SORYCODE_EXPERIMENTAL")
const enabledByExperimental = (name: string) =>
  Config.all({ experimental, enabled: bool(name) }).pipe(Config.map((flags) => flags.experimental || flags.enabled))
const defaultEnabled = (name: string) =>
  bool(name).pipe(Config.map((disabled) => !disabled))

export class Service extends ConfigService.Service<Service>()("@sorycode/RuntimeFlags", {
  autoShare: bool("SORYCODE_AUTO_SHARE"),
  pure: bool("SORYCODE_PURE"),
  disableDefaultPlugins: bool("SORYCODE_DISABLE_DEFAULT_PLUGINS"),
  disableAutoSubagents: bool("SORYCODE_DISABLE_AUTO_SUBAGENTS"),
  disableChannelDb: bool("SORYCODE_DISABLE_CHANNEL_DB"),
  disableEmbeddedWebUi: bool("SORYCODE_DISABLE_EMBEDDED_WEB_UI"),
  disableExternalSkills: bool("SORYCODE_DISABLE_EXTERNAL_SKILLS"),
  disableLspDownload: bool("SORYCODE_DISABLE_LSP_DOWNLOAD"),
  skipMigrations: bool("SORYCODE_SKIP_MIGRATIONS"),
  disableClaudeCodePrompt: Config.all({
    broad: bool("SORYCODE_DISABLE_CLAUDE_CODE"),
    direct: bool("SORYCODE_DISABLE_CLAUDE_CODE_PROMPT"),
  }).pipe(Config.map((flags) => flags.broad || flags.direct)),
  disableClaudeCodeSkills: Config.all({
    broad: bool("SORYCODE_DISABLE_CLAUDE_CODE"),
    direct: bool("SORYCODE_DISABLE_CLAUDE_CODE_SKILLS"),
  }).pipe(Config.map((flags) => flags.broad || flags.direct)),
  enableExa: Config.all({
    experimental,
    enabled: bool("SORYCODE_ENABLE_EXA"),
    legacy: bool("SORYCODE_EXPERIMENTAL_EXA"),
  }).pipe(Config.map((flags) => flags.experimental || flags.enabled || flags.legacy)),
  enableParallel: defaultEnabled("SORYCODE_DISABLE_PARALLEL"),
  enableExperimentalModels: bool("SORYCODE_ENABLE_EXPERIMENTAL_MODELS"),
  enableQuestionTool: bool("SORYCODE_ENABLE_QUESTION_TOOL"),
  experimentalScout: defaultEnabled("SORYCODE_DISABLE_SCOUT"),
  experimentalBackgroundSubagents: defaultEnabled("SORYCODE_DISABLE_BACKGROUND_SUBAGENTS"),
  experimentalBrowserTool: enabledByExperimental("SORYCODE_EXPERIMENTAL_BROWSER_TOOL"),
  experimentalLspTy: bool("SORYCODE_EXPERIMENTAL_LSP_TY"),
  experimentalLspTool: defaultEnabled("SORYCODE_DISABLE_LSP_TOOL"),
  experimentalOxfmt: enabledByExperimental("SORYCODE_EXPERIMENTAL_OXFMT"),
  experimentalPlanMode: enabledByExperimental("SORYCODE_EXPERIMENTAL_PLAN_MODE"),
  experimentalEventSystem: enabledByExperimental("SORYCODE_EXPERIMENTAL_EVENT_SYSTEM"),
  experimentalWorkspaces: enabledByExperimental("SORYCODE_EXPERIMENTAL_WORKSPACES"),
  experimentalIconDiscovery: enabledByExperimental("SORYCODE_EXPERIMENTAL_ICON_DISCOVERY"),
  outputTokenMax: positiveInteger("SORYCODE_EXPERIMENTAL_OUTPUT_TOKEN_MAX"),
  bashDefaultTimeoutMs: positiveInteger("SORYCODE_EXPERIMENTAL_BASH_DEFAULT_TIMEOUT_MS"),
  llmStreamIdleTimeoutMs: positiveInteger("SORYCODE_EXPERIMENTAL_LLM_STREAM_IDLE_TIMEOUT_MS"),
  subagentTimeoutMs: positiveInteger("SORYCODE_EXPERIMENTAL_SUBAGENT_TIMEOUT_MS"),
  client: Config.string("SORYCODE_CLIENT").pipe(Config.withDefault("cli")),
}) {}

export type Info = Context.Service.Shape<typeof Service>

const emptyConfigLayer = Service.defaultLayer.pipe(
  Layer.provide(ConfigProvider.layer(ConfigProvider.fromUnknown({}))),
  Layer.orDie,
)

export const layer = (overrides: Partial<Info> = {}) =>
  Layer.effect(
    Service,
    Effect.gen(function* () {
      const flags = yield* Service
      return Service.of({ ...flags, ...overrides })
    }),
  ).pipe(Layer.provide(emptyConfigLayer))

export const defaultLayer = Service.defaultLayer.pipe(Layer.orDie)

export * as RuntimeFlags from "./runtime-flags"
