import { afterEach, expect, mock, test } from "bun:test"
import type { Hooks } from "@sorycode-ai/plugin"
import { GeminiCodeAssistAuthPlugin } from "@/plugin/gemini-code-assist"

const originalFetch = globalThis.fetch

afterEach(() => {
  globalThis.fetch = originalFetch
})

const pluginInput = {
  client: {
    auth: {
      set: async () => {},
    },
  } as never,
  project: {} as never,
  directory: "",
  worktree: "",
  experimental_workspace: {
    register() {},
  },
  serverUrl: new URL("https://example.com"),
  $: {} as never,
}

function makeHookInput(providerID: string, apiId: string) {
  return {
    sessionID: "session",
    agent: "build",
    provider: {} as never,
    message: {} as never,
    model: {
      providerID,
      api: { id: apiId, url: "", npm: "@ai-sdk/google" },
      capabilities: {
        reasoning: true,
        temperature: true,
        attachment: true,
        toolcall: true,
        input: { text: true, audio: false, image: true, video: false, pdf: false },
        output: { text: true, audio: false, image: false, video: false, pdf: false },
        interleaved: false,
      },
    } as never,
  }
}

function makeHookOutput(): Parameters<NonNullable<Hooks["chat.params"]>>[1] {
  return {
    temperature: 1,
    topP: 0.95,
    topK: 64,
    maxOutputTokens: 65_536,
    options: {
      thinkingConfig: {
        includeThoughts: true,
        thinkingLevel: "high",
      },
    },
  }
}

test("normalizes Code Assist params through the standard chat.params hook", async () => {
  const hooks = await GeminiCodeAssistAuthPlugin(pluginInput)
  const output = makeHookOutput()

  await hooks["chat.params"]!(makeHookInput("gemini-code-assist", "gemini-2.5-flash"), output)

  expect(output.maxOutputTokens).toBe(65_536)
  expect(output.options.thinkingConfig).toEqual({
    includeThoughts: true,
    thinkingBudget: 8192,
  })
})

test("ignores params for other providers", async () => {
  const hooks = await GeminiCodeAssistAuthPlugin(pluginInput)
  const output = makeHookOutput()

  await hooks["chat.params"]!(makeHookInput("google", "gemini-2.5-flash"), output)

  expect(output.maxOutputTokens).toBe(65_536)
  expect(output.options.thinkingConfig).toEqual({
    includeThoughts: true,
    thinkingLevel: "high",
  })
})

test("keeps SoryCode prompt and tools when wrapping Google requests for Code Assist", async () => {
  let codeAssistBody: Record<string, unknown> | undefined
  globalThis.fetch = mock(async (requestInput: RequestInfo | URL, init?: RequestInit) => {
    const url = requestInput instanceof URL ? requestInput.toString() : typeof requestInput === "string" ? requestInput : requestInput.url
    if (url.includes(":loadCodeAssist")) {
      return new Response(JSON.stringify({ cloudaicompanionProject: "project" }), { status: 200 })
    }
    if (url.includes(":streamGenerateContent")) {
      codeAssistBody = JSON.parse(String(init?.body)) as Record<string, unknown>
      return new Response('data: {"response":{"candidates":[]},"traceId":"trace"}\n\n', {
        status: 200,
        headers: { "Content-Type": "text/event-stream" },
      })
    }
    return new Response("unexpected", { status: 500 })
  }) as unknown as typeof fetch

  const hooks = await GeminiCodeAssistAuthPlugin(pluginInput)
  if (!hooks.auth?.loader) throw new Error("Gemini Code Assist auth loader is missing")
  const auth = await hooks.auth.loader(async () => ({
    type: "oauth" as const,
    access: "access",
    refresh: "refresh",
    expires: Date.now() + 60_000,
  }), {} as never)

  await auth.fetch!("https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:streamGenerateContent", {
    method: "POST",
    headers: {
      "x-session-affinity": "session",
      "x-sorycode-request": "message",
      "x-goog-api-key": "dummy",
    },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: "SoryCode Gemini prompt" }] },
      tools: [{ functionDeclarations: [{ name: "read" }] }],
      toolConfig: { functionCallingConfig: { mode: "AUTO" } },
      contents: [{ role: "user", parts: [{ text: "salut" }] }],
    }),
  })

  expect(codeAssistBody?.model).toBe("gemini-2.5-flash")
  expect(codeAssistBody?.project).toBe("project")
  expect(codeAssistBody?.user_prompt_id).toBe("message")
  expect(codeAssistBody?.request).toEqual({
    session_id: "session",
    systemInstruction: { parts: [{ text: "SoryCode Gemini prompt" }] },
    tools: [{ functionDeclarations: [{ name: "read" }] }],
    toolConfig: { functionCallingConfig: { mode: "AUTO" } },
    contents: [{ role: "user", parts: [{ text: "salut" }] }],
  })
})

test("adds missing Gemini thought signatures to replayed tool calls", async () => {
  let codeAssistBody: Record<string, unknown> | undefined
  globalThis.fetch = mock(async (requestInput: RequestInfo | URL, init?: RequestInit) => {
    const url = requestInput instanceof URL ? requestInput.toString() : typeof requestInput === "string" ? requestInput : requestInput.url
    if (url.includes(":loadCodeAssist")) {
      return new Response(JSON.stringify({ cloudaicompanionProject: "project" }), { status: 200 })
    }
    if (url.includes(":streamGenerateContent")) {
      codeAssistBody = JSON.parse(String(init?.body)) as Record<string, unknown>
      return new Response('data: {"response":{"candidates":[]},"traceId":"trace"}\n\n', {
        status: 200,
        headers: { "Content-Type": "text/event-stream" },
      })
    }
    return new Response("unexpected", { status: 500 })
  }) as unknown as typeof fetch

  const hooks = await GeminiCodeAssistAuthPlugin(pluginInput)
  if (!hooks.auth?.loader) throw new Error("Gemini Code Assist auth loader is missing")
  const auth = await hooks.auth.loader(async () => ({
    type: "oauth" as const,
    access: "access",
    refresh: "refresh",
    expires: Date.now() + 60_000,
  }), {} as never)

  await auth.fetch!("https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:streamGenerateContent", {
    method: "POST",
    headers: {
      "x-session-affinity": "session",
      "x-goog-api-key": "dummy",
    },
    body: JSON.stringify({
      contents: [
        { role: "user", parts: [{ text: "lis le projet" }] },
        { role: "model", parts: [{ functionCall: { name: "default_api:bash", args: { command: "ls" } } }] },
        { role: "user", parts: [{ functionResponse: { name: "default_api:bash", response: { output: "ok" } } }] },
        {
          role: "model",
          parts: [
            { functionCall: { name: "default_api:bash", args: { command: "pwd" } } },
            { functionCall: { name: "default_api:read", args: { path: "README.md" } } },
          ],
        },
      ],
    }),
  })

  expect(codeAssistBody?.request).toMatchObject({
    contents: [
      {
        role: "user",
        parts: [{ text: "lis le projet" }],
      },
      {
        role: "model",
        parts: [{ functionCall: { name: "bash", args: { command: "ls" } }, thoughtSignature: "skip_thought_signature_validator" }],
      },
      {
        role: "user",
        parts: [{ functionResponse: { name: "bash", response: { output: "ok" } } }],
      },
      {
        role: "model",
        parts: [
          { functionCall: { name: "bash", args: { command: "pwd" } }, thoughtSignature: "skip_thought_signature_validator" },
          { functionCall: { name: "read", args: { path: "README.md" } }, thoughtSignature: "skip_thought_signature_validator" },
        ],
      },
    ],
  })
})

test("normalizes Code Assist snake_case thought signatures for the Google SDK", async () => {
  globalThis.fetch = mock(async (requestInput: RequestInfo | URL) => {
    const url = requestInput instanceof URL ? requestInput.toString() : typeof requestInput === "string" ? requestInput : requestInput.url
    if (url.includes(":loadCodeAssist")) {
      return new Response(JSON.stringify({ cloudaicompanionProject: "project" }), { status: 200 })
    }
    if (url.includes(":streamGenerateContent")) {
      return new Response(
        'data: {"response":{"candidates":[{"content":{"parts":[{"functionCall":{"name":"default_api:bash","args":{}},"thought_signature":"real-signature"}]}}]},"traceId":"trace"}\n\n',
        {
          status: 200,
          headers: { "Content-Type": "text/event-stream" },
        },
      )
    }
    return new Response("unexpected", { status: 500 })
  }) as unknown as typeof fetch

  const hooks = await GeminiCodeAssistAuthPlugin(pluginInput)
  if (!hooks.auth?.loader) throw new Error("Gemini Code Assist auth loader is missing")
  const auth = await hooks.auth.loader(async () => ({
    type: "oauth" as const,
    access: "access",
    refresh: "refresh",
    expires: Date.now() + 60_000,
  }), {} as never)

  const response = await auth.fetch!("https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:streamGenerateContent", {
    method: "POST",
    headers: {
      "x-session-affinity": "session",
      "x-goog-api-key": "dummy",
    },
    body: JSON.stringify({
      contents: [{ role: "user", parts: [{ text: "salut" }] }],
    }),
  })

  const text = await response.text()
  expect(text).toContain('"thoughtSignature":"real-signature"')
  expect(text).toContain('"name":"bash"')
  expect(text).not.toContain("default_api:")
})

test("keeps Code Assist thoughts as non-visible thought parts", async () => {
  globalThis.fetch = mock(async (requestInput: RequestInfo | URL) => {
    const url = requestInput instanceof URL ? requestInput.toString() : typeof requestInput === "string" ? requestInput : requestInput.url
    if (url.includes(":loadCodeAssist")) {
      return new Response(JSON.stringify({ cloudaicompanionProject: "project" }), { status: 200 })
    }
    if (url.includes(":streamGenerateContent")) {
      return new Response(
        'data: {"response":{"candidates":[{"content":{"parts":[{"thought":"Considering package engines","thought_signature":"thought-sig"}]}}]},"traceId":"trace"}\n\n',
        {
          status: 200,
          headers: { "Content-Type": "text/event-stream" },
        },
      )
    }
    return new Response("unexpected", { status: 500 })
  }) as unknown as typeof fetch

  const hooks = await GeminiCodeAssistAuthPlugin(pluginInput)
  if (!hooks.auth?.loader) throw new Error("Gemini Code Assist auth loader is missing")
  const auth = await hooks.auth.loader(async () => ({
    type: "oauth" as const,
    access: "access",
    refresh: "refresh",
    expires: Date.now() + 60_000,
  }), {} as never)

  const response = await auth.fetch!("https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:streamGenerateContent", {
    method: "POST",
    headers: {
      "x-session-affinity": "session",
      "x-goog-api-key": "dummy",
    },
    body: JSON.stringify({
      contents: [{ role: "user", parts: [{ text: "continue" }] }],
    }),
  })

  const text = await response.text()
  expect(text).toContain('"text":"Considering package engines"')
  expect(text).toContain('"thought":true')
  expect(text).toContain('"thoughtSignature":"thought-sig"')
  expect(text).not.toContain("[Thought:")
  expect(text).not.toContain("thought_signature")
})
