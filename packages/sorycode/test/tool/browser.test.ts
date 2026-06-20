import { expect } from "bun:test"
import { Cause, Effect, Exit, Layer } from "effect"
import { Agent } from "@/agent/agent"
import { BrowserTool } from "@/tool/browser"
import { MessageID, SessionID } from "@/session/schema"
import { Truncate } from "@/tool/truncate"
import { testEffect } from "../lib/effect"

const it = testEffect(Layer.mergeAll(Agent.defaultLayer, Truncate.defaultLayer))

function context() {
  return {
    sessionID: SessionID.make("session_browser_test"),
    messageID: MessageID.make("msg_browser_test"),
    agent: "browser",
    abort: new AbortController().signal,
    messages: [],
    metadata: () => Effect.void,
    ask: () => Effect.void,
  }
}

it.instance(
  "blocks browser navigation outside agent allowedDomains before launching Playwright",
  () =>
    Effect.gen(function* () {
      const tool = yield* BrowserTool
      const def = yield* tool.init()

      const exit = yield* def
        .execute({ action: "open", url: "https://evil.example/path" }, context())
        .pipe(Effect.exit)

      expect(Exit.isFailure(exit)).toBe(true)
      if (Exit.isFailure(exit)) {
        const error = Cause.squash(exit.cause)
        if (!(error instanceof Error)) throw new Error("expected browser tool error")
        expect(error.message).toContain("allowedDomains")
        expect(error.message).toContain("docs.example.com")
      }
    }),
  {
    config: {
      agent: {
        browser: {
          browser: {
            allowedDomains: ["docs.example.com", "*.sorycode.ai"],
          },
        },
      },
    },
  },
)
