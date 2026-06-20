import { Effect, Schema } from "effect"
import * as Tool from "./tool"
import DESCRIPTION from "./browser.txt"
import { Agent } from "@/agent/agent"

const Parameters = Schema.Struct({
  action: Schema.Literals(["open", "observe", "click", "type", "press", "screenshot", "close"]).annotate({
    description: "Browser action to perform.",
  }),
  url: Schema.optional(Schema.String).annotate({ description: "HTTP(S) URL to open. Required for action=open." }),
  selector: Schema.optional(Schema.String).annotate({
    description: "CSS selector used by click or type.",
  }),
  text: Schema.optional(Schema.String).annotate({ description: "Text used by type." }),
  key: Schema.optional(Schema.String).annotate({ description: "Keyboard key used by press." }),
})

type BrowserModule = {
  chromium: {
    launch(input: { headless: boolean }): Promise<BrowserLike>
  }
}

type BrowserLike = {
  newContext(): Promise<BrowserContextLike>
  close(): Promise<void>
}

type BrowserContextLike = {
  newPage(): Promise<PageLike>
  close(): Promise<void>
}

type PageLike = {
  goto(url: string, options: { waitUntil: "domcontentloaded"; timeout: number }): Promise<unknown>
  title(): Promise<string>
  url(): string
  locator(selector: string): LocatorLike
  keyboard: { press(key: string): Promise<void> }
  screenshot(options: { type: "png"; fullPage: boolean; timeout: number }): Promise<Uint8Array>
}

type LocatorLike = {
  click(options: { timeout: number }): Promise<void>
  fill(text: string, options: { timeout: number }): Promise<void>
  evaluateAll<T>(fn: (nodes: Element[]) => T): Promise<T>
}

type BrowserState = {
  browser: BrowserLike
  context: BrowserContextLike
  page: PageLike
  lastUsed: number
}

type BrowserMetadata = {
  url?: string
  title?: string
}

const sessions = new Map<string, BrowserState>()
const timeout = 15_000
const maxTextLength = 4_000
const maxElementCount = 40
const idleMs = 10 * 60 * 1000

export const BrowserTool = Tool.define(
  "browser",
  Effect.gen(function* () {
    const agents = yield* Agent.Service
    return {
      description: DESCRIPTION,
      parameters: Parameters,
      execute: (params: Schema.Schema.Type<typeof Parameters>, ctx: Tool.Context) =>
        Effect.gen(function* () {
          yield* cleanupExpired()

          if (params.action === "close") {
            yield* closeSession(ctx.sessionID)
            return {
              title: "Browser closed",
              output: "Browser closed.",
              metadata: {},
            } satisfies Tool.ExecuteResult<BrowserMetadata>
          }

          const state =
            params.action === "open"
              ? yield* openPage(ctx, yield* requireAllowedUrl(agents, ctx.agent, requireUrl(params.url)))
              : yield* requireSession(ctx.sessionID)
          touch(ctx.sessionID, state)

          if (params.action === "open") return yield* observePage(state, "Browser opened")
          if (params.action === "observe") return yield* observePage(state, "Browser observed")

          if (params.action === "click") {
            const selector = requireSelector(params.selector, "click")
            yield* askForCurrentPage(ctx, state, params.action)
            yield* Effect.promise(() => state.page.locator(selector).click({ timeout }))
            return yield* observePage(state, `Clicked ${selector}`)
          }

          if (params.action === "type") {
            const selector = requireSelector(params.selector, "type")
            if (params.text === undefined) throw new Error("The browser type action requires text.")
            const text = params.text
            yield* askForCurrentPage(ctx, state, params.action)
            yield* Effect.promise(() => state.page.locator(selector).fill(text, { timeout }))
            return yield* observePage(state, `Typed into ${selector}`)
          }

          if (params.action === "press") {
            if (!params.key) throw new Error("The browser press action requires key.")
            const key = params.key
            yield* askForCurrentPage(ctx, state, params.action)
            yield* Effect.promise(() => state.page.keyboard.press(key))
            return yield* observePage(state, `Pressed ${key}`)
          }

          yield* askForCurrentPage(ctx, state, params.action)
          const image = yield* Effect.promise(() => state.page.screenshot({ type: "png", fullPage: false, timeout }))
          return {
            title: "Browser screenshot",
            output: `Captured screenshot for ${state.page.url()}`,
            metadata: { url: state.page.url() },
            attachments: [
              {
                type: "file" as const,
                mime: "image/png",
                filename: "browser.png",
                url: `data:image/png;base64,${Buffer.from(image).toString("base64")}`,
              },
            ],
          } satisfies Tool.ExecuteResult<BrowserMetadata>
        }).pipe(Effect.orDie),
    }
  }),
)

function requireUrl(url: string | undefined) {
  if (!url) throw new Error("The browser open action requires url.")
  const parsed = new URL(url)
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error("Browser URLs must start with http:// or https://")
  }
  return parsed
}

const requireAllowedUrl = Effect.fn("BrowserTool.requireAllowedUrl")(function* (
  agents: Agent.Interface,
  agentName: string,
  url: URL,
) {
  const agent = yield* agents.get(agentName).pipe(Effect.catchCause(() => Effect.succeed(undefined)))
  const domains = allowedDomains(agent)
  if (!domains.length) return url
  if (domains.some((domain) => matchDomain(url.hostname, domain))) return url
  throw new Error(
    `Browser navigation to ${url.hostname} is blocked by agent.options.browser.allowedDomains. Allowed domains: ${domains.join(", ")}`,
  )
})

function allowedDomains(agent: Agent.Info | undefined) {
  const browser = agent?.options.browser
  if (!browser || typeof browser !== "object") return []
  const domains = Reflect.get(browser, "allowedDomains")
  if (!Array.isArray(domains)) return []
  return domains.filter((domain): domain is string => typeof domain === "string" && domain.length > 0)
}

function matchDomain(hostname: string, pattern: string) {
  const clean = pattern.toLowerCase()
  const host = hostname.toLowerCase()
  if (clean.startsWith("*.")) return host === clean.slice(2) || host.endsWith(clean.slice(1))
  return host === clean
}

function requireSelector(selector: string | undefined, action: string) {
  if (!selector) throw new Error(`The browser ${action} action requires selector.`)
  return selector
}

function touch(sessionID: string, state: BrowserState) {
  sessions.set(sessionID, { ...state, lastUsed: Date.now() })
}

function requireSession(sessionID: string) {
  return Effect.sync(() => {
    const state = sessions.get(sessionID)
    if (!state) throw new Error("No browser page is open for this session. Call browser with action=open first.")
    return state
  })
}

function openPage(ctx: Tool.Context, url: URL) {
  return Effect.gen(function* () {
    yield* ctx.ask({
      permission: "browser",
      patterns: [url.origin],
      always: [url.origin],
      metadata: { action: "open", url: url.toString() },
    })
    yield* closeSession(ctx.sessionID)
    const playwright = yield* loadPlaywright()
    const browser = yield* Effect.promise(() => playwright.chromium.launch({ headless: true }))
    const context = yield* Effect.promise(() => browser.newContext())
    const page = yield* Effect.promise(() => context.newPage())
    yield* Effect.promise(() => page.goto(url.toString(), { waitUntil: "domcontentloaded", timeout }))
    const state = { browser, context, page, lastUsed: Date.now() }
    sessions.set(ctx.sessionID, state)
    return state
  })
}

function askForCurrentPage(ctx: Tool.Context, state: BrowserState, action: string) {
  return Effect.gen(function* () {
    yield* ctx.ask({
      permission: "browser",
      patterns: [new URL(state.page.url()).origin],
      always: [new URL(state.page.url()).origin],
      metadata: { action, url: state.page.url() },
    })
  })
}

function observePage(state: BrowserState, title: string): Effect.Effect<Tool.ExecuteResult<BrowserMetadata>> {
  return Effect.gen(function* () {
    const pageTitle = yield* Effect.promise(() => state.page.title())
    const elements = yield* Effect.promise(() =>
      state.page.locator("a,button,input,textarea,select,[role=button],[role=link]").evaluateAll((nodes) =>
        nodes.slice(0, maxElementCount).map((node) => ({
          tag: node.tagName.toLowerCase(),
          text: (node.textContent ?? "").replace(/\s+/g, " ").trim().slice(0, 120),
          aria: node.getAttribute("aria-label") ?? "",
          placeholder: node.getAttribute("placeholder") ?? "",
        })),
      ),
    )
    const body = yield* Effect.promise(() =>
      state.page
        .locator("body")
        .evaluateAll((nodes) => (nodes[0]?.textContent ?? "").replace(/\s+/g, " ").trim().slice(0, maxTextLength)),
    )
    return {
      title,
      metadata: { url: state.page.url(), title: pageTitle },
      output: [
        `URL: ${state.page.url()}`,
        `Title: ${pageTitle || "(untitled)"}`,
        "",
        "Text:",
        body || "(no visible text captured)",
        "",
        "Interactive elements:",
        elements.length
          ? elements
              .map(
                (item, index) =>
                  `${index + 1}. <${item.tag}> ${[item.text, item.aria, item.placeholder].filter(Boolean).join(" | ")}`,
              )
              .join("\n")
          : "(none captured)",
      ].join("\n"),
    } satisfies Tool.ExecuteResult<BrowserMetadata>
  })
}

function loadPlaywright() {
  return Effect.tryPromise({
    try: async () => {
      const moduleName = "playwright"
      const module = await import(moduleName)
      return module as BrowserModule
    },
    catch: (error) =>
      new Error(
        `Playwright is not available for the experimental browser tool: ${error instanceof Error ? error.message : String(error)}`,
      ),
  })
}

function closeSession(sessionID: string) {
  return Effect.promise(async () => {
    const state = sessions.get(sessionID)
    if (!state) return
    sessions.delete(sessionID)
    await state.context.close().catch(() => undefined)
    await state.browser.close().catch(() => undefined)
  })
}

function cleanupExpired() {
  return Effect.promise(async () => {
    const now = Date.now()
    await Promise.all(
      [...sessions.entries()]
        .filter((entry) => now - entry[1].lastUsed > idleMs)
        .map(async (entry) => {
          sessions.delete(entry[0])
          await entry[1].context.close().catch(() => undefined)
          await entry[1].browser.close().catch(() => undefined)
        }),
    )
  })
}
