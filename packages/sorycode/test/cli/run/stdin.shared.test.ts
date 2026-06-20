import { describe, expect, test } from "bun:test"
import { resolveRunInput } from "@/cli/cmd/run/stdin.shared"

describe("run stdin prompt resolution", () => {
  test("uses piped stdin as the prompt when no message was provided", () => {
    expect(resolveRunInput("", "prompt from stdin\n")).toBe("prompt from stdin\n")
    expect(resolveRunInput(undefined, "prompt from stdin\n")).toBe("prompt from stdin\n")
  })

  test("preserves the message when piped stdin is empty", () => {
    expect(resolveRunInput("summarize", "")).toBe("summarize")
    expect(resolveRunInput("summarize", undefined)).toBe("summarize")
  })

  test("appends piped stdin as explicit context when a message is provided", () => {
    expect(resolveRunInput("Summarize this concisely", "my output\n")).toBe(
      "Summarize this concisely\n\n<stdin>\nmy output\n</stdin>",
    )
  })

  test("terminates stdin context on a new line when piped stdin has no trailing newline", () => {
    expect(resolveRunInput("Summarize this concisely", "my output")).toBe(
      "Summarize this concisely\n\n<stdin>\nmy output\n</stdin>",
    )
  })
})
