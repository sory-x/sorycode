import { BusEvent } from "@/bus/bus-event"
import { InstanceState } from "@/effect/instance-state"
import { EffectBridge } from "@/effect/bridge"
import type { InstanceContext } from "@/project/instance-context"
import { SessionID, MessageID } from "@/session/schema"
import { Effect, Layer, Context, Schema } from "effect"
import { Config } from "@/config/config"
import { MCP } from "../mcp"
import { Skill } from "../skill"
import PROMPT_INITIALIZE from "./template/initialize.txt"
import PROMPT_CHECKPOINT from "./template/checkpoint.txt"
import PROMPT_CHECKPOINT_DELETE from "./template/checkpoint-delete.txt"
import PROMPT_CHECKPOINT_LIST from "./template/checkpoint-list.txt"
import PROMPT_CHECKPOINT_RESUME from "./template/checkpoint-resume.txt"
import PROMPT_CHECKPOINT_SAVE from "./template/checkpoint-save.txt"
import PROMPT_AGENTS from "./template/agents.txt"
import PROMPT_DIFF from "./template/diff.txt"
import PROMPT_IDE from "./template/ide.txt"
import PROMPT_MEMORY from "./template/memory.txt"
import PROMPT_REVIEW from "./template/review.txt"
import PROMPT_FEATURE_DEV from "./template/feature-dev.txt"
import PROMPT_HOOKIFY from "./template/hookify.txt"
import PROMPT_HOOKIFY_HELP from "./template/hookify-help.txt"
import PROMPT_HOOKIFY_LIST from "./template/hookify-list.txt"
import PROMPT_POLICY from "./template/policy.txt"
import PROMPT_POLICY_VALIDATE from "./template/policy-validate.txt"
import PROMPT_PLUGIN_DEV from "./template/plugin-dev.txt"
import PROMPT_PLUGIN_DEV_VALIDATE from "./template/plugin-dev-validate.txt"
import PROMPT_PS from "./template/ps.txt"
import PROMPT_RESTORE from "./template/restore.txt"
import PROMPT_STOP from "./template/stop.txt"
import PROMPT_TOOLS from "./template/tools.txt"
import PROMPT_TRUST from "./template/trust.txt"

type State = {
  commands: Record<string, Info>
}

export const Event = {
  Executed: BusEvent.define(
    "command.executed",
    Schema.Struct({
      name: Schema.String,
      sessionID: SessionID,
      arguments: Schema.String,
      messageID: MessageID,
    }),
  ),
}

export const Info = Schema.Struct({
  name: Schema.String,
  description: Schema.optional(Schema.String),
  agent: Schema.optional(Schema.String),
  model: Schema.optional(Schema.String),
  source: Schema.optional(Schema.Literals(["command", "mcp", "skill"])),
  // Some command templates are lazy promises from MCP prompt resolution.
  template: Schema.Unknown,
  subtask: Schema.optional(Schema.Boolean),
  hints: Schema.Array(Schema.String),
}).annotate({ identifier: "Command" })

export type Info = Omit<Schema.Schema.Type<typeof Info>, "template"> & { template: Promise<string> | string }

export function hints(template: string) {
  const result: string[] = []
  const numbered = template.match(/\$\d+/g)
  if (numbered) {
    for (const match of [...new Set(numbered)].sort()) result.push(match)
  }
  if (template.includes("$ARGUMENTS")) result.push("$ARGUMENTS")
  if (template.includes("{{args}}")) result.push("{{args}}")
  return result
}

export const Default = {
  AGENTS: "agents",
  CHECKPOINT: "checkpoint",
  CHECKPOINT_DELETE: "checkpoint:delete",
  CHECKPOINT_LIST: "checkpoint:list",
  CHECKPOINT_RESUME: "checkpoint:resume",
  CHECKPOINT_SAVE: "checkpoint:save",
  DIFF: "diff",
  FEATURE_DEV: "feature-dev",
  HOOKIFY: "hookify",
  HOOKIFY_HELP: "hookify:help",
  HOOKIFY_LIST: "hookify:list",
  IDE: "ide",
  INIT: "init",
  MEMORY: "memory",
  PERMISSIONS: "permissions",
  POLICY: "policy",
  POLICY_VALIDATE: "policy:validate",
  PLUGIN_DEV: "plugin-dev",
  PLUGIN_DEV_VALIDATE: "plugin-dev:validate",
  PS: "ps",
  REVIEW: "review",
  RESTORE: "restore",
  STOP: "stop",
  SUBAGENTS: "subagents",
  TOOLS: "tools",
  TRUST: "trust",
} as const

export interface Interface {
  readonly get: (name: string) => Effect.Effect<Info | undefined>
  readonly list: () => Effect.Effect<Info[]>
}

export class Service extends Context.Service<Service, Interface>()("@sorycode/Command") {}

export const layer = Layer.effect(
  Service,
  Effect.gen(function* () {
    const config = yield* Config.Service
    const mcp = yield* MCP.Service
    const skill = yield* Skill.Service

    const init = Effect.fn("Command.state")(function* (ctx: InstanceContext) {
      const cfg = yield* config.get()
      const bridge = yield* EffectBridge.make()
      const commands: Record<string, Info> = {}

      commands[Default.AGENTS] = {
        name: Default.AGENTS,
        description: "inspect available and running agents",
        source: "command",
        get template() {
          return PROMPT_AGENTS
        },
        hints: hints(PROMPT_AGENTS),
      }
      commands[Default.INIT] = {
        name: Default.INIT,
        description: "guided AGENTS.md setup",
        source: "command",
        get template() {
          return PROMPT_INITIALIZE.replace("${path}", ctx.worktree)
        },
        hints: hints(PROMPT_INITIALIZE),
      }
      commands[Default.CHECKPOINT] = {
        name: Default.CHECKPOINT,
        description: "inspect or mark restore checkpoints",
        source: "command",
        get template() {
          return PROMPT_CHECKPOINT
        },
        hints: hints(PROMPT_CHECKPOINT),
      }
      commands[Default.CHECKPOINT_SAVE] = {
        name: Default.CHECKPOINT_SAVE,
        description: "save a named checkpoint note",
        source: "command",
        get template() {
          return PROMPT_CHECKPOINT_SAVE
        },
        hints: hints(PROMPT_CHECKPOINT_SAVE),
      }
      commands[Default.CHECKPOINT_LIST] = {
        name: Default.CHECKPOINT_LIST,
        description: "list session checkpoint restore points",
        source: "command",
        get template() {
          return PROMPT_CHECKPOINT_LIST
        },
        hints: hints(PROMPT_CHECKPOINT_LIST),
      }
      commands[Default.CHECKPOINT_RESUME] = {
        name: Default.CHECKPOINT_RESUME,
        description: "resume from a named checkpoint",
        source: "command",
        get template() {
          return PROMPT_CHECKPOINT_RESUME
        },
        hints: hints(PROMPT_CHECKPOINT_RESUME),
      }
      commands[Default.CHECKPOINT_DELETE] = {
        name: Default.CHECKPOINT_DELETE,
        description: "retire a named checkpoint note",
        source: "command",
        get template() {
          return PROMPT_CHECKPOINT_DELETE
        },
        hints: hints(PROMPT_CHECKPOINT_DELETE),
      }
      commands[Default.DIFF] = {
        name: Default.DIFF,
        description: "show current git diff and untracked files",
        source: "command",
        get template() {
          return PROMPT_DIFF
        },
        hints: hints(PROMPT_DIFF),
      }
      commands[Default.FEATURE_DEV] = {
        name: Default.FEATURE_DEV,
        description: "Claude-style feature workflow with exploration, design, implementation, review",
        source: "command",
        get template() {
          return PROMPT_FEATURE_DEV
        },
        hints: hints(PROMPT_FEATURE_DEV),
      }
      commands[Default.HOOKIFY] = {
        name: Default.HOOKIFY,
        description: "create or update local hookify rules",
        source: "command",
        get template() {
          return PROMPT_HOOKIFY
        },
        hints: hints(PROMPT_HOOKIFY),
      }
      commands[Default.HOOKIFY_LIST] = {
        name: Default.HOOKIFY_LIST,
        description: "list local hookify rules",
        source: "command",
        get template() {
          return PROMPT_HOOKIFY_LIST
        },
        hints: hints(PROMPT_HOOKIFY_LIST),
      }
      commands[Default.HOOKIFY_HELP] = {
        name: Default.HOOKIFY_HELP,
        description: "explain local hookify rule syntax",
        source: "command",
        get template() {
          return PROMPT_HOOKIFY_HELP
        },
        hints: hints(PROMPT_HOOKIFY_HELP),
      }
      commands[Default.IDE] = {
        name: Default.IDE,
        description: "inspect IDE companion integration",
        source: "command",
        get template() {
          return PROMPT_IDE
        },
        hints: hints(PROMPT_IDE),
      }
      commands[Default.MEMORY] = {
        name: Default.MEMORY,
        description: "inspect SoryCode memory and project instructions",
        source: "command",
        get template() {
          return PROMPT_MEMORY
        },
        hints: hints(PROMPT_MEMORY),
      }
      commands[Default.PLUGIN_DEV] = {
        name: Default.PLUGIN_DEV,
        description: "create or improve local SoryCode plugin packs",
        source: "command",
        get template() {
          return PROMPT_PLUGIN_DEV
        },
        hints: hints(PROMPT_PLUGIN_DEV),
      }
      commands[Default.PLUGIN_DEV_VALIDATE] = {
        name: Default.PLUGIN_DEV_VALIDATE,
        description: "validate local SoryCode plugin packs",
        source: "command",
        get template() {
          return PROMPT_PLUGIN_DEV_VALIDATE
        },
        hints: hints(PROMPT_PLUGIN_DEV_VALIDATE),
      }
      commands[Default.PS] = {
        name: Default.PS,
        description: "list SoryCode managed processes and background tasks",
        source: "command",
        get template() {
          return PROMPT_PS
        },
        hints: hints(PROMPT_PS),
      }
      commands[Default.POLICY] = {
        name: Default.POLICY,
        description: "audit effective SoryCode permission policy",
        source: "command",
        get template() {
          return PROMPT_POLICY
        },
        hints: hints(PROMPT_POLICY),
      }
      commands[Default.PERMISSIONS] = {
        name: Default.PERMISSIONS,
        description: "inspect SoryCode permissions and policy",
        source: "command",
        get template() {
          return PROMPT_POLICY
        },
        hints: hints(PROMPT_POLICY),
      }
      commands[Default.POLICY_VALIDATE] = {
        name: Default.POLICY_VALIDATE,
        description: "validate SoryCode permission policy and propose fixes",
        source: "command",
        get template() {
          return PROMPT_POLICY_VALIDATE
        },
        hints: hints(PROMPT_POLICY_VALIDATE),
      }
      commands[Default.REVIEW] = {
        name: Default.REVIEW,
        description: "review changes [commit|branch|pr], defaults to uncommitted",
        agent: "code-reviewer",
        source: "command",
        get template() {
          return PROMPT_REVIEW.replace("${path}", ctx.worktree)
        },
        subtask: true,
        hints: hints(PROMPT_REVIEW),
      }
      commands[Default.RESTORE] = {
        name: Default.RESTORE,
        description: "inspect or restore session checkpoints",
        source: "command",
        get template() {
          return PROMPT_RESTORE
        },
        hints: hints(PROMPT_RESTORE),
      }
      commands[Default.STOP] = {
        name: Default.STOP,
        description: "stop managed background processes or tasks",
        source: "command",
        get template() {
          return PROMPT_STOP
        },
        hints: hints(PROMPT_STOP),
      }
      commands[Default.SUBAGENTS] = {
        name: Default.SUBAGENTS,
        description: "inspect available and running subagents",
        source: "command",
        get template() {
          return PROMPT_AGENTS
        },
        hints: hints(PROMPT_AGENTS),
      }
      commands[Default.TOOLS] = {
        name: Default.TOOLS,
        description: "inspect tool orchestration state",
        source: "command",
        get template() {
          return PROMPT_TOOLS
        },
        hints: hints(PROMPT_TOOLS),
      }
      commands[Default.TRUST] = {
        name: Default.TRUST,
        description: "inspect workspace trust and policy-sensitive files",
        source: "command",
        get template() {
          return PROMPT_TRUST
        },
        hints: hints(PROMPT_TRUST),
      }

      for (const [name, command] of Object.entries(cfg.command ?? {})) {
        commands[name] = {
          name,
          agent: command.agent,
          model: command.model,
          description: command.description,
          source: "command",
          get template() {
            return command.template
          },
          subtask: command.subtask,
          hints: hints(command.template),
        }
      }

      for (const [name, prompt] of Object.entries(yield* mcp.prompts())) {
        commands[name] = {
          name,
          source: "mcp",
          description: prompt.description,
          get template() {
            return bridge.promise(
              mcp
                .getPrompt(
                  prompt.client,
                  prompt.name,
                  prompt.arguments
                    ? Object.fromEntries(prompt.arguments.map((argument, i) => [argument.name, `$${i + 1}`]))
                    : {},
                )
                .pipe(
                  Effect.map(
                    (template) =>
                      template?.messages
                        .map((message) => (message.content.type === "text" ? message.content.text : ""))
                        .join("\n") || "",
                  ),
                ),
            )
          },
          hints: prompt.arguments?.map((_, i) => `$${i + 1}`) ?? [],
        }
      }

      for (const item of yield* skill.all()) {
        if (commands[item.name]) continue
        commands[item.name] = {
          name: item.name,
          description: item.description,
          source: "skill",
          get template() {
            return item.content
          },
          hints: [],
        }
      }

      return {
        commands,
      }
    })

    const state = yield* InstanceState.make<State>((ctx) => init(ctx))

    const get = Effect.fn("Command.get")(function* (name: string) {
      const s = yield* InstanceState.get(state)
      return s.commands[name]
    })

    const list = Effect.fn("Command.list")(function* () {
      const s = yield* InstanceState.get(state)
      return Object.values(s.commands)
    })

    return Service.of({ get, list })
  }),
)

export const defaultLayer = layer.pipe(
  Layer.provide(Config.defaultLayer),
  Layer.provide(MCP.defaultLayer),
  Layer.provide(Skill.defaultLayer),
)

export * as Command from "."
