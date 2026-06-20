import { describe, expect, test } from "bun:test"
import { tool, type ModelMessage } from "ai"
import z from "zod"
import { LLM } from "../../src/session/llm"
import { ModelID, ProviderID } from "../../src/provider/schema"
import type { Provider } from "../../src/provider/provider"

const tools = {
  read: tool({
    description: "Read a file",
    inputSchema: z.object({ filePath: z.string() }),
    execute: async () => ({ output: "" }),
  }),
}

function model(overrides: Partial<Provider.Model> = {}): Provider.Model {
  return {
    id: ModelID.make("test-model"),
    providerID: ProviderID.make("test"),
    api: {
      id: "test-model",
      url: "https://api.test.com",
      npm: "@ai-sdk/openai-compatible",
    },
    name: "Test Model",
    capabilities: {
      temperature: true,
      reasoning: false,
      attachment: false,
      toolcall: true,
      input: { text: true, audio: false, image: false, video: false, pdf: false },
      output: { text: true, audio: false, image: false, video: false, pdf: false },
      interleaved: false,
    },
    cost: {
      input: 0,
      output: 0,
      cache: { read: 0, write: 0 },
    },
    limit: {
      context: 100_000,
      output: 8_000,
    },
    options: {},
    headers: {},
    family: "",
    release_date: "2026-01-01",
    status: "active",
    ...overrides,
  }
}

describe("session.llm.resolveToolChoice", () => {
  test("requires tool use for workspace inspection requests", () => {
    expect(
      LLM.resolveToolChoice({
        messages: [{ role: "user", content: "etudis le dossier cosmic-epoch au complet" }],
        tools,
      }),
    ).toBe("required")
  })

  test("does not force tools for simple conversation", () => {
    expect(
      LLM.resolveToolChoice({
        messages: [{ role: "user", content: "salut" }],
        tools,
      }),
    ).toBeUndefined()
  })

  test("keeps explicit tool choice", () => {
    expect(
      LLM.resolveToolChoice({
        messages: [{ role: "user", content: "etudis le projet" }],
        tools,
        toolChoice: "none",
      }),
    ).toBe("none")
  })

  test("uses recent user context for short follow-up commands", () => {
    const messages: ModelMessage[] = [
      { role: "user", content: "etudis le dossier cosmic-epoch au complet" },
      { role: "assistant", content: "Je vais regarder." },
      { role: "user", content: "commence" },
    ]

    expect(LLM.resolveToolChoice({ messages, tools })).toBe("required")
  })

  test("requires tools for French action follow-ups after workspace context", () => {
    const messages: ModelMessage[] = [
      { role: "user", content: "corrige les erreurs dans le projet" },
      { role: "assistant", content: "Je vais analyser." },
      { role: "user", content: "ok fais sa" },
    ]

    expect(LLM.resolveToolChoice({ messages, tools })).toBe("required")
  })

  test("keeps forced tool choice for ordinary tool-capable models", () => {
    expect(
      LLM.resolveToolChoiceForModel({
        model: model(),
        messages: [{ role: "user", content: "etudis ce projet" }],
        tools,
      }),
    ).toBe("required")
  })

  test("does not force required tool choice for DeepSeek thinking models", () => {
    expect(
      LLM.resolveToolChoiceForModel({
        model: model({
          id: ModelID.make("deepseek-v3.2-thinking"),
          providerID: ProviderID.make("deepseek"),
          api: {
            id: "deepseek-v3.2-thinking",
            url: "https://api.deepseek.com",
            npm: "@ai-sdk/openai-compatible",
          },
          family: "deepseek-thinking",
          capabilities: {
            temperature: true,
            reasoning: true,
            attachment: false,
            toolcall: true,
            input: { text: true, audio: false, image: false, video: false, pdf: false },
            output: { text: true, audio: false, image: false, video: false, pdf: false },
            interleaved: { field: "reasoning_content" },
          },
        }),
        messages: [{ role: "user", content: "etudis ce projet" }],
        tools,
      }),
    ).toBeUndefined()
  })

  test("does not force required tool choice for Big Pickle", () => {
    expect(
      LLM.resolveToolChoiceForModel({
        model: model({
          id: ModelID.make("big-pickle"),
          providerID: ProviderID.make("sorycode"),
          api: {
            id: "big-pickle",
            url: "https://api.sorycode.ai",
            npm: "@ai-sdk/openai-compatible",
          },
          name: "Big Pickle",
          family: "big-pickle",
          capabilities: {
            temperature: true,
            reasoning: true,
            attachment: false,
            toolcall: true,
            input: { text: true, audio: false, image: false, video: false, pdf: false },
            output: { text: true, audio: false, image: false, video: false, pdf: false },
            interleaved: { field: "reasoning_content" },
          },
        }),
        messages: [{ role: "user", content: "etudis ce projet" }],
        tools,
      }),
    ).toBeUndefined()
  })
})
