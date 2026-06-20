import { describe, expect, test } from "bun:test"
import fs from "fs/promises"
import path from "path"
import { PluginPack } from "../../src/plugin/pack"
import { tmpdir } from "../fixture/fixture"

describe("plugin pack", () => {
  test("lists local pack manifests without loading JS plugins", async () => {
    await using tmp = await tmpdir()
    const root = path.join(tmp.path, ".sorycode", "plugins", "feature-dev")
    await fs.mkdir(path.join(root, ".sorycode-plugin"), { recursive: true })
    await Bun.write(
      path.join(root, ".sorycode-plugin", "plugin.json"),
      JSON.stringify({
        name: "feature-dev",
        version: "0.0.1",
        description: "Feature workflow",
        context: "SORYCODE.md",
        excludeTools: ["webfetch"],
        settings: [{ name: "API Key", env: "FEATURE_API_KEY", sensitive: true }],
        commands: ["feature-dev"],
        agents: ["feature-dev/code-explorer"],
        skills: ["feature-dev-planning"],
      }),
    )

    const packs = await PluginPack.listLocal(path.join(tmp.path, ".sorycode"))
    expect(packs.length).toBe(1)
    expect(packs[0].root).toBe(root)
    expect(packs[0].manifest.name).toBe("feature-dev")
    expect(packs[0].manifest.context).toBe("SORYCODE.md")
    expect(packs[0].manifest.excludeTools).toEqual(["webfetch"])
    expect(packs[0].manifest.commands).toEqual(["feature-dev"])
  })

  test("rejects invalid manifests", async () => {
    await using tmp = await tmpdir()
    const file = path.join(tmp.path, "plugin.json")
    await Bun.write(file, JSON.stringify({ version: "0.0.1" }))

    await expect(PluginPack.readManifest(file)).rejects.toThrow()
  })

  test("validates listed pack files", async () => {
    await using tmp = await tmpdir()
    const root = path.join(tmp.path, ".sorycode", "plugins", "safety")
    await fs.mkdir(path.join(root, ".sorycode-plugin"), { recursive: true })
    await fs.mkdir(path.join(root, "commands"), { recursive: true })
    await fs.mkdir(path.join(root, "agents"), { recursive: true })
    await fs.mkdir(path.join(root, "skills", "guard"), { recursive: true })
    await fs.mkdir(path.join(root, "hooks"), { recursive: true })
    await Bun.write(path.join(root, "SORYCODE.md"), "Safety pack context")
    await Bun.write(path.join(root, "commands", "safety.md"), "Safety command")
    await Bun.write(path.join(root, "agents", "reviewer.md"), "Safety reviewer")
    await Bun.write(path.join(root, "skills", "guard", "SKILL.md"), "---\nname: safety-guard\n---\n# Guard")
    await Bun.write(path.join(root, "hooks", "hookify.no-secret.local.md"), "---\npattern: SECRET\n---")
    await Bun.write(
      path.join(root, ".sorycode-plugin", "plugin.json"),
      JSON.stringify({
        name: "safety",
        context: "SORYCODE.md",
        excludeTools: ["webfetch"],
        settings: [{ name: "Token", env: "SAFETY_TOKEN" }],
        mcp: {
          helper: {
            type: "local",
            command: ["bun", "run", "server.ts"],
          },
        },
        commands: ["safety"],
        agents: ["safety/reviewer"],
        skills: ["safety-guard"],
        hooks: ["no-secret"],
      }),
    )

    const result = await PluginPack.validateLocal(path.join(tmp.path, ".sorycode"))
    expect(result[0].issues).toEqual([])
  })

  test("reports missing listed pack files", async () => {
    await using tmp = await tmpdir()
    const root = path.join(tmp.path, ".sorycode", "plugins", "broken")
    await fs.mkdir(path.join(root, ".sorycode-plugin"), { recursive: true })
    await Bun.write(
      path.join(root, ".sorycode-plugin", "plugin.json"),
      JSON.stringify({ name: "broken", commands: ["broken"], agents: ["broken/reviewer"] }),
    )

    const result = await PluginPack.validateLocal(path.join(tmp.path, ".sorycode"))
    expect(result[0].issues.map((item) => item.message)).toEqual([
      'Command "broken" is listed in the manifest but no markdown file was found.',
      'Agent "broken/reviewer" is listed in the manifest but no markdown file was found.',
    ])
  })

  test("validates Gemini-style manifest fields", async () => {
    await using tmp = await tmpdir()
    const root = path.join(tmp.path, ".sorycode", "plugins", "extended")
    await fs.mkdir(path.join(root, ".sorycode-plugin"), { recursive: true })
    await Bun.write(
      path.join(root, ".sorycode-plugin", "plugin.json"),
      JSON.stringify({
        name: "extended",
        context: ["missing.md", "../outside.md"],
        excludeTools: [""],
        settings: [{ name: "Token" }],
        mcp: {
          helper: {
            type: "local",
            command: ["./server.ts"],
          },
        },
      }),
    )

    const result = await PluginPack.validateLocal(path.join(tmp.path, ".sorycode"))
    expect(result[0].issues.map((item) => item.message)).toEqual([
      'Context file "missing.md" is listed in the manifest but was not found.',
      'Context file "../outside.md" is listed in the manifest but was not found.',
      "excludeTools contains an empty tool name.",
      'MCP server "helper" command "./server.ts" is path-like; prefer a package script or executable name for portability.',
      'Setting "Token" has no env target and cannot be injected yet.',
    ])
  })

  test("reports duplicate names inside and across packs", async () => {
    await using tmp = await tmpdir()
    const first = path.join(tmp.path, ".sorycode", "plugins", "one")
    const second = path.join(tmp.path, ".sorycode", "plugins", "two")
    await fs.mkdir(path.join(first, ".sorycode-plugin"), { recursive: true })
    await fs.mkdir(path.join(second, ".sorycode-plugin"), { recursive: true })
    await Bun.write(
      path.join(first, ".sorycode-plugin", "plugin.json"),
      JSON.stringify({
        name: "duplicate",
        context: ["SORYCODE.md", "SORYCODE.md"],
        commands: ["build", "build"],
        settings: [{ name: "Token" }, { name: "Token" }],
      }),
    )
    await Bun.write(path.join(second, ".sorycode-plugin", "plugin.json"), JSON.stringify({ name: "duplicate" }))

    const result = await PluginPack.validateLocal(path.join(tmp.path, ".sorycode"))
    expect(result.flatMap((item) => item.issues.map((issue) => issue.message))).toContain(
      'Pack name "duplicate" is used by multiple local manifests.',
    )
    expect(result[0].issues.map((item) => item.message)).toContain('context contains duplicate entry "SORYCODE.md".')
    expect(result[0].issues.map((item) => item.message)).toContain('commands contains duplicate entry "build".')
    expect(result[0].issues.map((item) => item.message)).toContain('settings contains duplicate entry "Token".')
  })
})
