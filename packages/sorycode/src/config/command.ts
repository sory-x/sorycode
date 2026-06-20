export * as ConfigCommand from "./command"

import * as Log from "@sorycode-ai/core/util/log"
import { Cause, Exit, Schema } from "effect"
import { NamedError } from "@sorycode-ai/core/util/error"
import { Glob } from "@sorycode-ai/core/util/glob"
import { Bus } from "@/bus"
import { configEntryNameFromPath, configPluginEntryNameFromPath } from "./entry-name"
import { InvalidError } from "./error"
import * as ConfigMarkdown from "./markdown"
import { ConfigModelID } from "./model-id"

const log = Log.create({ service: "config" })

export const Info = Schema.Struct({
  template: Schema.String,
  description: Schema.optional(Schema.String),
  agent: Schema.optional(Schema.String),
  model: Schema.optional(ConfigModelID),
  subtask: Schema.optional(Schema.Boolean),
})

export type Info = Schema.Schema.Type<typeof Info>

const decodeInfo = Schema.decodeUnknownExit(Info)
const COMMAND_PATTERNS = ["{command,commands}/**/*.{md,toml}", "{plugin,plugins}/*/{command,commands}/**/*.{md,toml}"]

export async function load(dir: string) {
  const result: Record<string, Info> = {}
  for (const item of (
    await Promise.all(
      COMMAND_PATTERNS.map((pattern) =>
        Glob.scan(pattern, {
          cwd: dir,
          absolute: true,
          dot: true,
          symlink: true,
        }),
      ),
    )
  ).flat()) {
    const loaded = await loadCommandFile(item).catch(async (err) => {
      const message = ConfigMarkdown.FrontmatterError.isInstance(err)
        ? err.data.message
        : `Failed to parse command ${item}`
      const { Session } = await import("@/session/session")
      void Bus.publish(Session.Event.Error, { error: new NamedError.Unknown({ message }).toObject() })
      log.error("failed to load command", { command: item, err })
      return undefined
    })
    if (!loaded) continue

    const normalizedItem = item.replaceAll("\\", "/")
    const name = normalizedItem.includes("/plugin/") || normalizedItem.includes("/plugins/")
      ? configPluginEntryNameFromPath(
          item,
          ["/.sorycode/plugin/", "/.sorycode/plugins/", "/plugin/", "/plugins/"],
          ["command", "commands"],
        )
      : configEntryNameFromPath(item, ["/.sorycode/command/", "/.sorycode/commands/", "/command/", "/commands/"])

    const config = {
      name,
      ...loaded.data,
      template: loaded.content.trim(),
    }
    const parsed = decodeInfo(config, { errors: "all", propertyOrder: "original" })
    if (Exit.isSuccess(parsed)) {
      result[config.name] = parsed.value
      continue
    }
    throw new InvalidError({ path: item, message: Cause.pretty(parsed.cause) }, { cause: Cause.squash(parsed.cause) })
  }
  return result
}

async function loadCommandFile(file: string) {
  if (pathExt(file) === ".toml") return parseTomlCommand(file)
  return ConfigMarkdown.parse(file)
}

async function parseTomlCommand(file: string) {
  const content = await Bun.file(file).text()
  return {
    data: {
      description: readTomlString(content, "description"),
    },
    content: readTomlString(content, "prompt") ?? "",
  }
}

function readTomlString(content: string, key: string) {
  const multiline = content.match(new RegExp(`(?:^|\\n)\\s*${key}\\s*=\\s*"""([\\s\\S]*?)"""`))
  if (multiline) return multiline[1]

  const line = content.match(new RegExp(`(?:^|\\n)\\s*${key}\\s*=\\s*(".*?"|'.*?'|[^\\r\\n#]+)`))
  if (!line) return undefined

  const value = line[1].trim()
  if (value.startsWith('"') && value.endsWith('"')) return value.slice(1, -1).replaceAll('\\"', '"')
  if (value.startsWith("'") && value.endsWith("'")) return value.slice(1, -1)
  return value.trim()
}

function pathExt(file: string) {
  return file.slice(file.lastIndexOf("."))
}
