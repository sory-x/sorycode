import path from "path"
import { Schema } from "effect"
import { Glob } from "@sorycode-ai/core/util/glob"
import { ConfigMarkdown } from "@/config/markdown"
import { ConfigMCP } from "@/config/mcp"

export const Setting = Schema.Struct({
  name: Schema.String,
  description: Schema.optional(Schema.String),
  env: Schema.optional(Schema.String),
  sensitive: Schema.optional(Schema.Boolean),
  required: Schema.optional(Schema.Boolean),
}).annotate({ identifier: "PluginPackSetting" })

export const Context = Schema.Union([Schema.String, Schema.Array(Schema.String)]).annotate({
  identifier: "PluginPackContext",
})

export const Manifest = Schema.Struct({
  name: Schema.String,
  version: Schema.optional(Schema.String),
  description: Schema.optional(Schema.String),
  compatibility: Schema.optional(Schema.String),
  context: Schema.optional(Context),
  excludeTools: Schema.optional(Schema.Array(Schema.String)),
  mcp: Schema.optional(Schema.Record(Schema.String, ConfigMCP.Info)),
  settings: Schema.optional(Schema.Array(Setting)),
  commands: Schema.optional(Schema.Array(Schema.String)),
  agents: Schema.optional(Schema.Array(Schema.String)),
  skills: Schema.optional(Schema.Array(Schema.String)),
  hooks: Schema.optional(Schema.Array(Schema.String)),
}).annotate({ identifier: "PluginPackManifest" })

export type Manifest = Schema.Schema.Type<typeof Manifest>

export type Pack = {
  root: string
  manifestPath: string
  manifest: Manifest
}

export type ValidationIssue = {
  pack: string
  path: string
  severity: "error" | "warning"
  message: string
}

export type Validation = {
  pack: Pack
  issues: ValidationIssue[]
}

export async function readManifest(file: string) {
  return Schema.decodeUnknownSync(Manifest)(await Bun.file(file).json(), {
    errors: "all",
    propertyOrder: "original",
  })
}

export async function listLocal(dir: string) {
  const files = await Glob.scan("{plugin,plugins}/*/.sorycode-plugin/plugin.json", {
    cwd: dir,
    absolute: true,
    dot: true,
    symlink: true,
  }).catch(() => [])

  return (
    await Promise.all(
      files.toSorted().map(async (file) => ({
        root: path.dirname(path.dirname(file)),
        manifestPath: file,
        manifest: await readManifest(file),
      })),
    )
  ) satisfies Pack[]
}

export async function validateLocal(dir: string) {
  const packs = await listLocal(dir)
  const duplicatePacks = duplicates(packs.map((pack) => pack.manifest.name))
  return Promise.all(
    packs.map(async (pack) => {
      const validation = await validatePack(pack)
      if (duplicatePacks.has(pack.manifest.name)) {
        validation.issues.push(
          issue(pack, "warning", `Pack name "${pack.manifest.name}" is used by multiple local manifests.`),
        )
      }
      return validation
    }),
  )
}

async function validatePack(pack: Pack) {
  const issues: ValidationIssue[] = []
  issues.push(
    ...duplicateIssues(pack, "context", contextFiles(pack.manifest.context)),
    ...duplicateIssues(pack, "excludeTools", pack.manifest.excludeTools),
    ...duplicateIssues(pack, "commands", pack.manifest.commands),
    ...duplicateIssues(pack, "agents", pack.manifest.agents),
    ...duplicateIssues(pack, "skills", pack.manifest.skills),
    ...duplicateIssues(pack, "hooks", pack.manifest.hooks),
    ...duplicateIssues(
      pack,
      "settings",
      pack.manifest.settings?.map((setting) => setting.name),
    ),
  )

  for (const context of contextFiles(pack.manifest.context)) {
    if (!(await safeRelativeExists(pack.root, context))) {
      issues.push(issue(pack, "error", `Context file "${context}" is listed in the manifest but was not found.`))
    }
  }

  for (const tool of pack.manifest.excludeTools ?? []) {
    if (!tool.trim()) {
      issues.push(issue(pack, "error", "excludeTools contains an empty tool name."))
    }
  }

  for (const [name, server] of Object.entries(pack.manifest.mcp ?? {})) {
    if (server.type === "local") {
      const command = server.command[0]
      if (!command) {
        issues.push(issue(pack, "error", `MCP server "${name}" has an empty command.`))
        continue
      }
      if (path.isAbsolute(command) || command.startsWith("..") || command.includes("/") || command.includes("\\")) {
        issues.push(
          issue(
            pack,
            "warning",
            `MCP server "${name}" command "${command}" is path-like; prefer a package script or executable name for portability.`,
          ),
        )
      }
    }
  }

  for (const setting of pack.manifest.settings ?? []) {
    if (!setting.env) {
      issues.push(issue(pack, "warning", `Setting "${setting.name}" has no env target and cannot be injected yet.`))
    }
  }

  for (const command of pack.manifest.commands ?? []) {
    if (!(await existsAny(pack.root, ["command", "commands"], command, pack.manifest.name))) {
      issues.push(issue(pack, "error", `Command "${command}" is listed in the manifest but no markdown file was found.`))
    }
  }

  for (const agent of pack.manifest.agents ?? []) {
    if (!(await existsAny(pack.root, ["agent", "agents"], agent, pack.manifest.name))) {
      issues.push(issue(pack, "error", `Agent "${agent}" is listed in the manifest but no markdown file was found.`))
    }
  }

  const skillNames = await skills(pack.root)
  for (const skill of pack.manifest.skills ?? []) {
    if (!skillNames.has(skill)) {
      issues.push(issue(pack, "error", `Skill "${skill}" is listed in the manifest but no SKILL.md matched it.`))
    }
  }

  for (const hook of pack.manifest.hooks ?? []) {
    if (!(await hookExists(pack.root, hook))) {
      issues.push(issue(pack, "error", `Hook "${hook}" is listed in the manifest but no hookify rule was found.`))
    }
  }

  if (pack.manifest.name.includes(":")) {
    issues.push(issue(pack, "warning", `Pack name "${pack.manifest.name}" contains ":" which is not portable on Windows.`))
  }

  return { pack, issues } satisfies Validation
}

function contextFiles(context: Manifest["context"]) {
  if (!context) return []
  return Array.isArray(context) ? context : [context]
}

function issue(pack: Pack, severity: ValidationIssue["severity"], message: string): ValidationIssue {
  return { pack: pack.manifest.name, path: pack.manifestPath, severity, message }
}

function duplicateIssues(pack: Pack, field: string, values: readonly string[] | undefined): ValidationIssue[] {
  return Array.from(duplicates(values ?? [])).map((value) =>
    issue(pack, "warning", `${field} contains duplicate entry "${value}".`),
  )
}

function duplicates(values: readonly string[]) {
  return values.reduce(
    (state, value) => {
      if (state.seen.has(value)) state.duplicates.add(value)
      state.seen.add(value)
      return state
    },
    { seen: new Set<string>(), duplicates: new Set<string>() },
  ).duplicates
}

async function existsAny(root: string, dirs: string[], name: string, packName: string) {
  const localName = name === packName ? name : name.startsWith(`${packName}/`) ? name.slice(packName.length + 1) : name
  return (
    await Promise.all(dirs.flatMap((dir) => [Bun.file(path.join(root, dir, `${localName}.md`)).exists()]))
  ).some(Boolean)
}

async function safeRelativeExists(root: string, file: string) {
  if (path.isAbsolute(file)) return false
  if (file.split(/[\\/]/).includes("..")) return false
  return Bun.file(path.join(root, file)).exists()
}

async function skills(root: string) {
  const names = new Set<string>()
  const files = await Glob.scan("{skill,skills}/**/SKILL.md", { cwd: root, absolute: true, dot: true, symlink: true })
  await Promise.all(
    files.map(async (file) => {
      const md = await ConfigMarkdown.parse(file).catch(() => undefined)
      if (typeof md?.data.name === "string") names.add(md.data.name)
    }),
  )
  return names
}

async function hookExists(root: string, name: string) {
  return Bun.file(path.join(root, "hooks", `hookify.${name}.local.md`)).exists()
}

export * as PluginPack from "./pack"
