import type { Hooks, PluginInput } from "@sorycode-ai/plugin"
import * as Log from "@sorycode-ai/core/util/log"
import { OAUTH_DUMMY_KEY } from "../auth"
import { InstallationVersion } from "@sorycode-ai/core/installation/version"
import { CodeChallengeMethod, OAuth2Client } from "google-auth-library"
import crypto from "node:crypto"
import net from "node:net"
import { createServer } from "node:http"

const log = Log.create({ service: "plugin.gemini-code-assist" })

const projectIdCache = new Map<string, string>()
const projectIdResolved = new Set<string>()

const PROVIDER_ID = "gemini-code-assist"
const CLIENT_ID = "681255809395-oo8ft2oprdrnp9e3aqf6av3hmdib135j.apps.googleusercontent.com"
const CLIENT_SECRET = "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"
const CODE_ASSIST_ENDPOINT = process.env.CODE_ASSIST_ENDPOINT ?? "https://cloudcode-pa.googleapis.com"
const CODE_ASSIST_API_VERSION = process.env.CODE_ASSIST_API_VERSION ?? "v1internal"
const SIGN_IN_SUCCESS_URL = "https://developers.google.com/gemini-code-assist/auth_success_gemini"
const SIGN_IN_FAILURE_URL = "https://developers.google.com/gemini-code-assist/auth_failure_gemini"
const OAUTH_SCOPE = [
  "https://www.googleapis.com/auth/cloud-platform",
  "https://www.googleapis.com/auth/userinfo.email",
  "https://www.googleapis.com/auth/userinfo.profile",
]
const DEFAULT_THINKING_BUDGET = 8192
const DEFAULT_QUOTA_RETRY_DELAY_MS = 10_000

interface PendingOAuth {
  redirectUri: string
  state: string
  resolve: (tokens: GoogleTokenResponse) => void
  reject: (error: Error) => void
}

interface GoogleTokenResponse {
  access_token?: string | null
  refresh_token?: string | null
  expiry_date?: number | null
  expires_in?: number
}

interface GeminiUserTier {
  id?: string
  name?: string
  isDefault?: boolean
  hasOnboardedPreviously?: boolean
}

interface IneligibleTier {
  reasonCode?: string
  reasonMessage?: string
  validationUrl?: string
}

interface LoadCodeAssistResponse {
  currentTier?: GeminiUserTier | null
  allowedTiers?: GeminiUserTier[] | null
  ineligibleTiers?: IneligibleTier[] | null
  cloudaicompanionProject?: string | null
  paidTier?: GeminiUserTier | null
}

interface LongRunningOperationResponse {
  name?: string
  done?: boolean
  response?: {
    cloudaicompanionProject?: {
      id?: string
      name?: string
    }
  }
}

let oauthServer: ReturnType<typeof createServer> | undefined
let pendingOAuth: PendingOAuth | undefined

function createOAuthClient() {
  return new OAuth2Client({
    clientId: CLIENT_ID,
    clientSecret: CLIENT_SECRET,
  })
}

function buildClientMetadata(projectId?: string) {
  return {
    ideType: "IDE_UNSPECIFIED",
    platform: "PLATFORM_UNSPECIFIED",
    pluginType: "GEMINI",
    ...(projectId ? { duetProject: projectId } : {}),
  }
}

async function getAvailablePort() {
  const envPort = process.env.OAUTH_CALLBACK_PORT
  if (envPort) {
    const port = Number.parseInt(envPort, 10)
    if (!Number.isInteger(port) || port <= 0 || port > 65535) {
      throw new Error(`Invalid value for OAUTH_CALLBACK_PORT: "${envPort}"`)
    }
    return port
  }

  return new Promise<number>((resolve, reject) => {
    const server = net.createServer()
    server.listen(0)
    server.on("listening", () => {
      const address = server.address()
      server.close()
      server.unref()
      if (!address || typeof address === "string") {
        reject(new Error("Unable to allocate OAuth callback port"))
        return
      }
      resolve(address.port)
    })
    server.on("error", reject)
  })
}

async function startOAuthServer() {
  const port = await getAvailablePort()
  const host = process.env.OAUTH_CALLBACK_HOST || "127.0.0.1"
  const redirectUri = `http://127.0.0.1:${port}/oauth2callback`

  oauthServer = createServer((req, res) => {
    const url = new URL(req.url || "/", redirectUri)
    if (url.pathname !== "/oauth2callback") {
      pendingOAuth?.reject(new Error(`OAuth callback not received: ${url.pathname}`))
      pendingOAuth = undefined
      res.writeHead(301, { Location: SIGN_IN_FAILURE_URL })
      res.end()
      stopOAuthServer()
      return
    }

    const error = url.searchParams.get("error")
    if (error) {
      const message = url.searchParams.get("error_description") || error
      pendingOAuth?.reject(new Error(`Google OAuth error: ${message}`))
      pendingOAuth = undefined
      res.writeHead(301, { Location: SIGN_IN_FAILURE_URL })
      res.end()
      stopOAuthServer()
      return
    }

    const code = url.searchParams.get("code")
    const state = url.searchParams.get("state")
    if (!code || !pendingOAuth) {
      pendingOAuth?.reject(new Error("No authorization code received from Google OAuth"))
      pendingOAuth = undefined
      res.writeHead(301, { Location: SIGN_IN_FAILURE_URL })
      res.end()
      stopOAuthServer()
      return
    }
    if (state !== pendingOAuth.state) {
      pendingOAuth.reject(new Error("OAuth state mismatch. Possible CSRF attack or browser session issue."))
      pendingOAuth = undefined
      res.writeHead(301, { Location: SIGN_IN_FAILURE_URL })
      res.end()
      stopOAuthServer()
      return
    }

    const current = pendingOAuth
    pendingOAuth = undefined
    createOAuthClient()
      .getToken({ code, redirect_uri: current.redirectUri })
      .then((result) => current.resolve(result.tokens))
      .catch((err) => current.reject(err instanceof Error ? err : new Error(String(err))))
      .finally(stopOAuthServer)

    res.writeHead(301, { Location: SIGN_IN_SUCCESS_URL })
    res.end()
  })

  await new Promise<void>((resolve, reject) => {
    oauthServer!.listen(port, host, resolve)
    oauthServer!.on("error", reject)
  })

  return { port, redirectUri }
}

function stopOAuthServer() {
  if (!oauthServer) return
  oauthServer.close(() => log.info("gemini code assist oauth server stopped"))
  oauthServer = undefined
}

function waitForOAuthCallback(redirectUri: string, state: string) {
  return new Promise<GoogleTokenResponse>((resolve, reject) => {
    const timeout = setTimeout(() => {
      pendingOAuth = undefined
      reject(new Error("Authentication timed out after 5 minutes"))
      stopOAuthServer()
    }, 5 * 60 * 1000)

    pendingOAuth = {
      redirectUri,
      state,
      resolve: (tokens) => {
        clearTimeout(timeout)
        resolve(tokens)
      },
      reject: (error) => {
        clearTimeout(timeout)
        reject(error)
      },
    }
  })
}

function buildAuthorizeUrl(redirectUri: string, state: string) {
  return createOAuthClient().generateAuthUrl({
    redirect_uri: redirectUri,
    access_type: "offline",
    scope: OAUTH_SCOPE,
    state,
  })
}

async function refreshAccessToken(refreshToken: string) {
  const client = createOAuthClient()
  client.setCredentials({ refresh_token: refreshToken })
  const result = await client.refreshAccessToken()
  return result.credentials
}

async function fetchUserInfo(accessToken: string) {
  const response = await fetch("https://www.googleapis.com/oauth2/v2/userinfo", {
    headers: { Authorization: `Bearer ${accessToken}` },
  })
  if (!response.ok) throw new Error(`Google account verification failed: ${response.status}`)
  return response.json() as Promise<{ email?: string }>
}

async function loadCodeAssist(accessToken: string, projectId?: string) {
  return postCodeAssist<LoadCodeAssistResponse>(accessToken, "loadCodeAssist", {
    cloudaicompanionProject: projectId,
    metadata: buildClientMetadata(projectId),
  })
}

async function onboardUser(accessToken: string, tier: GeminiUserTier, projectId?: string) {
  const isFreeTier = tier.id === "free-tier"
  return postCodeAssist<LongRunningOperationResponse>(accessToken, "onboardUser", {
    tierId: tier.id,
    cloudaicompanionProject: isFreeTier ? undefined : projectId,
    metadata: isFreeTier ? buildClientMetadata() : buildClientMetadata(projectId),
  })
}

async function getOperation(accessToken: string, name: string) {
  const t0 = Date.now()
  const response = await fetch(`${CODE_ASSIST_ENDPOINT}/${CODE_ASSIST_API_VERSION}/${name}`, {
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
      "User-Agent": `sorycode/${InstallationVersion}`,
    },
  })
  log.info(`[GCA-OP] getOperation ${name} status=${response.status} elapsed=${Date.now() - t0}ms`)
  if (!response.ok) throw new Error(`Gemini Code Assist operation failed: ${response.status}`)
  return response.json() as Promise<LongRunningOperationResponse>
}

async function postCodeAssist<T>(accessToken: string, method: string, body: unknown) {
  const t0 = Date.now()
  log.info(`[GCA-POST] ${method} start`)
  const response = await fetch(`${CODE_ASSIST_ENDPOINT}/${CODE_ASSIST_API_VERSION}:${method}`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
      "User-Agent": `sorycode/${InstallationVersion}`,
    },
    body: JSON.stringify(body),
  })
  const elapsed = Date.now() - t0
  if (!response.ok) {
    const text = await response.text().catch(() => "???")
    log.error(`[GCA-POST] ${method} failed: status=${response.status} elapsed=${elapsed}ms body=${text.slice(0, 500)}`)
    throw new Error(`Gemini Code Assist ${method} failed: ${response.status}`)
  }
  log.info(`[GCA-POST] ${method} ok in ${elapsed}ms`)
  return response.json() as Promise<T>
}

async function setupCodeAssistUser(accessToken: string) {
  if (projectIdResolved.has(accessToken)) {
    const cached = projectIdCache.get(accessToken)
    log.info(`[GCA-SETUP] already resolved, cached projectId=${cached}`)
    return cached
  }
  projectIdResolved.add(accessToken)

  const t0 = Date.now()
  log.info(`[GCA-SETUP] loading code assist...`)
  let loaded = await loadCodeAssist(accessToken)
  log.info(`[GCA-SETUP] loadCodeAssist done in ${Date.now() - t0}ms: currentTier=${loaded.currentTier?.id} projectId=${loaded.cloudaicompanionProject} allowedTiers=${JSON.stringify(loaded.allowedTiers?.map(t => t.id))} ineligible=${JSON.stringify(loaded.ineligibleTiers?.map(t => t.reasonCode))}`)

  if (!loaded.currentTier && loaded.ineligibleTiers && loaded.ineligibleTiers.length > 0) {
    const validationTier = loaded.ineligibleTiers.find(
      (t) => t.validationUrl && t.reasonCode === "VALIDATION_REQUIRED",
    )
    if (validationTier?.validationUrl) {
      log.info("account validation required, opening browser")
      const { default: open } = await import("open")
      await open(validationTier.validationUrl)
      log.info("waiting 30s for user to complete validation, then retrying")
      await new Promise((resolve) => setTimeout(resolve, 30_000))
      loaded = await loadCodeAssist(accessToken)
      log.info(`[GCA-SETUP] reloaded after validation: currentTier=${loaded.currentTier?.id} projectId=${loaded.cloudaicompanionProject}`)
    }
  }

  if (loaded.cloudaicompanionProject) {
    projectIdCache.set(accessToken, loaded.cloudaicompanionProject)
    log.info(`[GCA-SETUP] projectId from loadCodeAssist: ${loaded.cloudaicompanionProject} (${Date.now() - t0}ms total)`)
    return loaded.cloudaicompanionProject
  }

  const tier = loaded.allowedTiers?.find((item) => item.isDefault) ?? loaded.allowedTiers?.[0] ?? loaded.currentTier
  if (!tier?.id) {
    log.error(`[GCA-SETUP] no tier available. allowed=${JSON.stringify(loaded.allowedTiers)} current=${JSON.stringify(loaded.currentTier)}`)
    return undefined
  }

  log.info(`[GCA-SETUP] onboardUser tier=${tier.id}...`)
  let operation = await onboardUser(accessToken, tier)
  let pollCount = 0
  while (!operation.done && operation.name) {
    pollCount++
    log.info(`[GCA-SETUP] polling operation ${operation.name} (attempt ${pollCount})...`)
    await new Promise((resolve) => setTimeout(resolve, 5000))
    operation = await getOperation(accessToken, operation.name)
  }
  const projectId = operation.response?.cloudaicompanionProject?.id
  if (projectId) projectIdCache.set(accessToken, projectId)
  log.info(`[GCA-SETUP] onboardUser done in ${Date.now() - t0}ms: projectId=${projectId} done=${operation.done}`)
  return projectId
}

function requireTokens(tokens: GoogleTokenResponse) {
  if (!tokens.access_token) throw new Error("Google OAuth did not return an access token")
  if (!tokens.refresh_token) throw new Error("Google OAuth did not return a refresh token")
  return {
    access: tokens.access_token,
    refresh: tokens.refresh_token,
    expires: tokens.expiry_date ?? Date.now() + (tokens.expires_in ?? 3600) * 1000,
  }
}

function getRequestUrl(requestInput: RequestInfo | URL) {
  return requestInput instanceof URL
    ? requestInput
    : new URL(typeof requestInput === "string" ? requestInput : requestInput.url)
}

function getBodyText(body: BodyInit | null | undefined) {
  if (typeof body === "string") return Promise.resolve(body)
  if (!body) return Promise.resolve("")
  return new Response(body).text()
}

function getCodeAssistModel(url: URL) {
  const match = url.pathname.match(/\/models\/([^:]+):(?:streamGenerateContent|generateContent)$/)
  return match ? decodeURIComponent(match[1]) : undefined
}

function isGenerateContentRequest(url: URL) {
  return url.hostname === "generativelanguage.googleapis.com" && url.pathname.endsWith(":generateContent")
}

function isStreamGenerateContentRequest(url: URL) {
  return url.hostname === "generativelanguage.googleapis.com" && url.pathname.endsWith(":streamGenerateContent")
}

function asRecord(input: unknown): Record<string, unknown> | undefined {
  return input && typeof input === "object" && !Array.isArray(input) ? (input as Record<string, unknown>) : undefined
}

const GOOGLE_ONE_AI_CREDIT_TYPE = "GOOGLE_ONE_AI"

function toCodeAssistRequest(
  model: string,
  body: Record<string, unknown>,
  projectId: string | undefined,
  sessionId: string | undefined,
  userPromptId: string | undefined,
) {
  return {
    model,
    project: projectId,
    user_prompt_id: userPromptId,
    request: sessionId ? { ...body, session_id: sessionId } : body,
    enabled_credit_types: [GOOGLE_ONE_AI_CREDIT_TYPE],
  }
}

function retryDelaySeconds(input: unknown): number | undefined {
  if (Array.isArray(input)) return input.map(retryDelaySeconds).find((value) => value !== undefined)
  const record = asRecord(input)
  if (!record) return undefined

  const retryDelay = typeof record.retryDelay === "string" ? record.retryDelay.match(/^(\d+(?:\.\d+)?)s$/) : undefined
  if (retryDelay) return Number.parseFloat(retryDelay[1])

  const message = typeof record.message === "string" ? record.message : undefined
  const fromMessage =
    message?.match(/(?:retry|reset) after (\d+(?:\.\d+)?)s/i) ?? message?.match(/retry in (\d+(?:\.\d+)?)s/i)
  if (fromMessage) return Number.parseFloat(fromMessage[1])

  return Object.values(record)
    .flatMap((value) => (Array.isArray(value) ? value : [value]))
    .map(retryDelaySeconds)
    .find((value) => value !== undefined)
}

function fallbackModels(model: string) {
  if (model.startsWith("gemini-3.1")) return ["gemini-3-pro-preview", "gemini-2.5-pro", "gemini-2.5-flash", "gemini-2.0-flash"]
  if (model.startsWith("gemini-3")) return ["gemini-2.5-pro", "gemini-2.5-flash", "gemini-2.0-flash"]
  if (model === "gemini-2.5-pro") return ["gemini-2.5-flash", "gemini-2.0-flash"]
  if (model === "gemini-2.5-flash") return ["gemini-2.0-flash", "gemini-2.0-pro"]
  if (model === "gemini-2.0-flash-lite") return ["gemini-2.0-flash", "gemini-2.0-pro", "gemini-1.5-pro"]
  if (model === "gemini-2.0-flash") return ["gemini-2.0-pro", "gemini-1.5-pro"]
  if (model === "gemini-2.0-pro") return ["gemini-1.5-pro"]
  return []
}

async function quotaRetryDelay(response: Response) {
  const seconds = retryDelaySeconds(await response.clone().json().catch(() => undefined))
  return seconds === undefined ? DEFAULT_QUOTA_RETRY_DELAY_MS : Math.ceil(seconds * 1000)
}

function sleep(ms: number, signal: AbortSignal | null | undefined) {
  return new Promise<void>((resolve, reject) => {
    if (signal?.aborted) return reject(signal.reason)
    const timeout = setTimeout(resolve, ms)
    signal?.addEventListener(
      "abort",
      () => {
        clearTimeout(timeout)
        reject(signal.reason)
      },
      { once: true },
    )
  })
}

async function withQuotaRetryHeaders(response: Response) {
  if (response.ok || response.headers.has("retry-after")) return response

  const seconds = retryDelaySeconds(await response.clone().json().catch(() => undefined))
  if (seconds === undefined) return response

  const headers = new Headers(response.headers)
  headers.set("retry-after", String(Math.ceil(seconds)))
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  })
}

async function transformCodeAssistResponse(response: Response) {
  if (!response.ok) return response
  const body = (await response.json()) as { response?: unknown; traceId?: string }
  return new Response(JSON.stringify({ responseId: body.traceId, ...((body.response ?? {}) as Record<string, unknown>) }), {
    status: response.status,
    statusText: response.statusText,
    headers: response.headers,
  })
}

function transformCodeAssistStream(response: Response) {
  if (!response.ok || !response.body) return response

  const decoder = new TextDecoder()
  const encoder = new TextEncoder()
  let buffer = ""
  let bufferedLines: string[] = []
  let chunkCount = 0
  let firstChunkTime: number | undefined

  const body = response.body.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        chunkCount++
        if (!firstChunkTime) firstChunkTime = Date.now()
        if (chunkCount <= 3) {
          log.info(`[GCA-STREAM] raw chunk #${chunkCount} size=${chunk.byteLength}`)
        }

        buffer += decoder.decode(chunk, { stream: true })
        const lines = buffer.split(/\r?\n/)
        buffer = lines.pop() ?? ""

        for (const line of lines) {
          if (line.startsWith("data: ")) {
            bufferedLines.push(line.slice(6).trim())
          } else if (line === "") {
            if (bufferedLines.length === 0) continue

            const data = bufferedLines.join("\n")
            bufferedLines = []
            if (!data || data === "[DONE]") {
              if (data === "[DONE]") log.info(`[GCA-STREAM] received [DONE] after ${chunkCount} chunks`)
              continue
            }

            try {
              const parsed = JSON.parse(data) as { response?: unknown; traceId?: string }
              const transformed = {
                responseId: parsed.traceId,
                ...((parsed.response ?? {}) as Record<string, unknown>),
              }
              controller.enqueue(encoder.encode(`data: ${JSON.stringify(transformed)}\n\n`))
            } catch {
              log.info(`[GCA-STREAM] malformed JSON chunk, skipping`)
            }
          }
        }
      },
      flush(controller) {
        if (buffer.startsWith("data: ")) bufferedLines.push(buffer.slice(6).trim())
        if (bufferedLines.length === 0) return

        const data = bufferedLines.join("\n")
        if (!data || data === "[DONE]") return

        try {
          const parsed = JSON.parse(data) as { response?: unknown; traceId?: string }
          const transformed = {
            responseId: parsed.traceId,
            ...((parsed.response ?? {}) as Record<string, unknown>),
          }
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(transformed)}\n\n`))
        } catch {
          // ignore malformed end of stream
        }
      },
    }),
  )

  return new Response(body, {
    status: response.status,
    statusText: response.statusText,
    headers: response.headers,
  })
}

function classifyRequest(model: string, body: Record<string, unknown>): string {
  const flashVersion = model === "auto-gemini-3" ? "gemini-3-flash-preview" : "gemini-2.5-flash"
  const proVersion = model === "auto-gemini-3" ? "gemini-3-pro-preview" : "gemini-2.5-pro"

  const contents = body.contents as Array<{ role: string; parts?: Array<{ text?: string }> }> | undefined
  if (!contents) return proVersion

  const lastUser = [...contents].reverse().find((c) => c.role === "user")
  if (!lastUser) return proVersion

  const text = lastUser.parts?.map((p) => p.text ?? "").join(" ") ?? ""

  const hasCodeBlock = text.includes("```") || text.includes("`")
  const hasFilePath = text.includes("/") && (text.includes(".ts") || text.includes(".js") || text.includes(".py") || text.includes(".rs") || text.includes(".go"))
  const isLong = text.length > 1000
  const hasFramework = /react|vue|angular|django|spring|express|next|nuxt/i.test(text)
  const referencesCodebase = /(?:function|class|import|export|const|let|interface|type)\s+\w+/i.test(text)

  if (hasCodeBlock || hasFilePath || isLong || hasFramework || referencesCodebase) return proVersion
  return flashVersion
}

async function fetchCodeAssistModel(
  requestInput: RequestInfo | URL,
  init: RequestInit | undefined,
  accessToken: string,
  projectId: string | undefined,
) {
  const sourceUrl = getRequestUrl(requestInput)
  const model = getCodeAssistModel(sourceUrl)
  if (!model || (!isGenerateContentRequest(sourceUrl) && !isStreamGenerateContentRequest(sourceUrl))) {
    return
  }

  const t0 = Date.now()
  const isStream = isStreamGenerateContentRequest(sourceUrl)
  log.info(`[GCA-API] model=${model} stream=${isStream} projectId=${projectId}`)

  const headers = new Headers(init?.headers)
  headers.delete("x-goog-api-key")
  headers.delete("X-Goog-Api-Key")
  headers.delete("x-vertex-ai-llm-shared-request-type")
  headers.set("Authorization", `Bearer ${accessToken}`)
  headers.set("Content-Type", "application/json")
  const sessionId = headers.get("x-session-affinity") ?? undefined
  const userPromptId = headers.get("x-sorycode-request") ?? sessionId

  const body = JSON.parse(await getBodyText(init?.body)) as Record<string, unknown>
  const resolvedModel = model.startsWith("auto-") ? classifyRequest(model, body) : model
  const post = (targetModel: string) => {
    const url = `${CODE_ASSIST_ENDPOINT}/${CODE_ASSIST_API_VERSION}:${
      isStream ? "streamGenerateContent?alt=sse" : "generateContent"
    }`
    log.info(`[GCA-API] POST ${url} model=${targetModel}`)
    return fetch(url, {
      ...init,
      method: "POST",
      headers,
      body: JSON.stringify(toCodeAssistRequest(targetModel, body, projectId, sessionId, userPromptId)),
    })
  }

  let response = await post(resolvedModel)
  const retryLimit = 3

  // On 404 (model not found): fallback to next model
  if (!response.ok && response.status === 404) {
    const fallbacks = fallbackModels(resolvedModel)
    for (const fb of fallbacks) {
      const t1 = Date.now()
      response = await post(fb)
      log.info(`[GCA-API] fallback ${fb} status=${response.status} in ${Date.now()-t1}ms`)
      if (response.ok || response.status !== 404) break
    }
  }

  // On 429 (quota): wait for reset, retry SAME model (all models share quota)
  for (let attempt = 0; attempt < retryLimit; attempt++) {
    if (response.ok) break
    if (response.status !== 429) break
    const delay = await quotaRetryDelay(response)
    log.info(`[GCA-API] 429 rate limited, waiting ${delay}ms then retrying (attempt ${attempt + 1}/${retryLimit})...`)
    await sleep(delay, init?.signal)
    response = await post(resolvedModel)
    log.info(`[GCA-API] retry ${attempt + 1} status=${response.status}`)
  }

  const retryableResponse = await withQuotaRetryHeaders(response)
  const totalTime = Date.now() - t0
  log.info(`[GCA-API] final status=${retryableResponse.status} totalTime=${totalTime}ms`)

  return isStream ? transformCodeAssistStream(retryableResponse) : transformCodeAssistResponse(retryableResponse)
}

export async function GeminiCodeAssistAuthPlugin(input: PluginInput): Promise<Hooks> {
  return {
    "chat.params": async (incoming, output) => {
      if (incoming.model.providerID !== PROVIDER_ID) return
    },
    auth: {
      provider: PROVIDER_ID,
      async loader(getAuth) {
        const auth = await getAuth()
        if (auth.type !== "oauth") return {}
        let projectId: string | undefined

        return {
          apiKey: OAUTH_DUMMY_KEY,
          async fetch(requestInput: RequestInfo | URL, init?: RequestInit) {
            const currentAuth = await getAuth()
            if (currentAuth.type !== "oauth") {
              log.info("auth type is not oauth, falling back to default fetch")
              return fetch(requestInput, init)
            }

            const fetchStart = Date.now()
            const requestUrl = getRequestUrl(requestInput)
            log.info(`[GCA-FETCH] intercepted request: ${requestUrl.pathname}`)

            if (!currentAuth.access || currentAuth.expires < Date.now() + 60_000) {
              log.info("[GCA-AUTH] refreshing access token")
              const t0 = Date.now()
              try {
                const tokens = await refreshAccessToken(currentAuth.refresh)
                if (!tokens.access_token) throw new Error("Google OAuth refresh did not return an access token")
                await input.client.auth.set({
                  path: { id: PROVIDER_ID },
                  body: {
                    type: "oauth",
                    refresh: tokens.refresh_token ?? currentAuth.refresh,
                    access: tokens.access_token,
                    expires: tokens.expiry_date ?? Date.now() + 3600 * 1000,
                  },
                })
                currentAuth.access = tokens.access_token
                currentAuth.expires = tokens.expiry_date ?? Date.now() + 3600 * 1000
                log.info(`[GCA-AUTH] token refreshed in ${Date.now() - t0}ms`)
              } catch (err) {
                log.error(`[GCA-AUTH] token refresh failed in ${Date.now() - t0}ms: ${err}`)
                throw err
              }
            }

            const headers = new Headers(init?.headers)
            headers.delete("x-goog-api-key")
            headers.delete("X-Goog-Api-Key")
            headers.set("Authorization", `Bearer ${currentAuth.access}`)
            headers.set("User-Agent", `sorycode/${InstallationVersion}`)

            if (isGenerateContentRequest(requestUrl) || isStreamGenerateContentRequest(requestUrl)) {
              if (!projectId) {
                log.info(`[GCA-PROJECT] resolving projectId for the first time...`)
                const t0 = Date.now()
                projectId = await setupCodeAssistUser(currentAuth.access)
                log.info(`[GCA-PROJECT] projectId resolved in ${Date.now() - t0}ms: ${projectId}`)
              } else {
                log.info(`[GCA-PROJECT] using cached projectId: ${projectId}`)
              }
            }

            const codeAssistResponse = await fetchCodeAssistModel(requestInput, init, currentAuth.access, projectId)
            if (codeAssistResponse) {
              log.info(`[GCA-FETCH] Code Assist handled request in ${Date.now() - fetchStart}ms (status=${codeAssistResponse.status})`)
              return codeAssistResponse
            }

            log.info(`[GCA-FETCH] no Code Assist match, falling through to default fetch`)
            return fetch(requestInput, {
              ...init,
              headers,
            })
          },
        }
      },
      methods: [
        {
          label: "Google Gemini Code Assist (browser)",
          type: "oauth",
          authorize: async () => {
            const { redirectUri } = await startOAuthServer()
            const state = crypto.randomBytes(32).toString("hex")
            const authUrl = buildAuthorizeUrl(redirectUri, state)
            const callbackPromise = waitForOAuthCallback(redirectUri, state)

            return {
              url: authUrl,
              instructions: "Complete Google authorization in your browser. SoryCode will verify the login after the callback.",
              method: "auto" as const,
              callback: async () => {
                const tokens = requireTokens(await callbackPromise)
                await fetchUserInfo(tokens.access)
                await setupCodeAssistUser(tokens.access)
                return {
                  type: "success" as const,
                  refresh: tokens.refresh,
                  access: tokens.access,
                  expires: tokens.expires,
                }
              },
            }
          },
        },
        {
          label: "Google Gemini Code Assist (auth code)",
          type: "oauth",
          authorize: async () => {
            const redirectUri = "https://codeassist.google.com/authcode"
            const codeVerifier = await createOAuthClient().generateCodeVerifierAsync()
            const authUrl = createOAuthClient().generateAuthUrl({
              redirect_uri: redirectUri,
              access_type: "offline",
              scope: OAUTH_SCOPE,
              code_challenge_method: CodeChallengeMethod.S256,
              code_challenge: codeVerifier.codeChallenge,
              state: crypto.randomBytes(32).toString("hex"),
            })

            return {
              url: authUrl,
              instructions: "Open the URL, authorize Google Gemini Code Assist, then paste the authorization code.",
              method: "code" as const,
              callback: async (code: string) => {
                const result = await createOAuthClient().getToken({
                  code,
                  codeVerifier: codeVerifier.codeVerifier,
                  redirect_uri: redirectUri,
                })
                const tokens = requireTokens(result.tokens)
                await fetchUserInfo(tokens.access)
                await setupCodeAssistUser(tokens.access)
                return {
                  type: "success" as const,
                  refresh: tokens.refresh,
                  access: tokens.access,
                  expires: tokens.expires,
                }
              },
            }
          },
        },
      ],
    },
  }
}
