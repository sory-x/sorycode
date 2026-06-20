# Codex app-server parity

## Scope

This note maps Codex `app-server` / desktop protocol behavior to the current
SoryCode HTTP server and desktop sidecar. It is based on:

- `compare-projets-differents/codex-main/codex-rs/app-server/README.md`
- `compare-projets-differents/codex-main/codex-rs/app-server-protocol/schema/typescript/ClientRequest.ts`
- `compare-projets-differents/codex-main/codex-rs/app-server-protocol/schema/typescript/ServerNotification.ts`
- `compare-projets-differents/codex-main/codex-rs/cli/src/main.rs`
- `compare-projets-differents/codex-main/codex-rs/app-server/src/lib.rs`
- `compare-projets-differents/codex-main/codex-rs/app-server/src/message_processor.rs`
- `packages/sorycode/src/server/routes/instance/httpapi/*`
- `packages/desktop/src/main/*`
- `packages/desktop/src/renderer/index.tsx`
- `packages/desktop/src/preload/index.ts`

## Codex app-server surface

- Wire protocol: bidirectional JSON-RPC 2.0 without the on-wire `jsonrpc`
  field. Transports are `stdio://`, `ws://IP:PORT`, `unix://`, and `off`.
  WebSocket mode has `/readyz` and `/healthz`; Unix mode is a WebSocket upgrade
  over a local socket and can be reached through `codex app-server proxy`.
- Lifecycle: every connection must call `initialize` once before any other
  request. The response returns runtime metadata; capabilities can opt into
  experimental API and opt out of exact notification method names.
- Dispatcher architecture: `app-server/src/lib.rs` owns transport acceptors,
  inbound queues, outbound routing, connection state, remote control, and
  graceful restart. `message_processor.rs` gates initialization and dispatches
  each `ClientRequest` to narrow request processors.
- CLI tooling: `codex app-server` runs the server; subcommands include
  `daemon bootstrap/start/restart/stop/version`, `proxy`, `generate-ts`, and
  `generate-json-schema`. A top-level `remote-control` command starts/stops the
  managed app-server daemon.
- Core model: `Thread`, `Turn`, and `Item`. Threads support start, resume,
  fork, list, loaded list, read, archive/unarchive, unsubscribe, name update,
  metadata update, memory mode, goal set/get/clear, compaction, rollback, and
  shell command. Turns support start, steer, interrupt, realtime, and review.
- Streaming model: server notifications include thread status/name/archive,
  turn started/completed, item started/completed, assistant deltas, plan/diff
  updates, command output deltas, file change deltas, MCP progress, permission
  review, account updates, config warnings, and realtime audio/text events.
- Utility APIs: filesystem read/write/copy/remove/watch, sandboxed
  `command/exec`, unsandboxed experimental process spawn, model/provider
  metadata, experimental features, collaboration modes, skills/hooks/plugins,
  marketplace, apps, MCP OAuth/status/resource/tool calls, config read/write,
  requirements, account login/rate limits, feedback, external-agent import,
  Windows sandbox setup, fuzzy search, auth status, conversation summary, and
  git diff to remote.

## SoryCode equivalents

- Server transport is HTTP REST plus SSE, assembled in
  `packages/sorycode/src/server/routes/instance/httpapi/server.ts`.
  `api.ts` registers typed Effect `HttpApi` groups. Raw routes are currently
  used for SSE and PTY WebSocket, not JSON-RPC.
- Event streaming exists through `/event` and `/global/event` in
  `handlers/event.ts` and `handlers/global.ts`. Events are bus/EventV2 payloads,
  not Codex `ServerNotification` payloads.
- Session APIs map partially to Codex thread/turn behavior:
  `groups/session.ts` and `handlers/session.ts` provide session list/get/create,
  fork, archive via update, abort, messages, prompt, async prompt, command,
  shell, summarize/compact, revert, permissions, and message/part mutation.
  `groups/v2/session.ts`, `groups/v2/message.ts`, and their handlers add
  cursor pagination, prompt, compact, wait, and context on `/api/session`.
- Provider/model/config/MCP/permission/file/project APIs exist as REST groups:
  `groups/provider.ts`, `groups/v2/provider.ts`, `groups/v2/model.ts`,
  `groups/config.ts`, `groups/mcp.ts`, `groups/permission.ts`, and
  `groups/file.ts`.
- Desktop starts a local HTTP sidecar in `packages/desktop/src/main/server.ts`
  and checks `/global/health`. `packages/desktop/src/main/index.ts` picks a
  loopback port, creates a Basic Auth password, spawns the sidecar, then exposes
  the HTTP connection to the renderer. The renderer consumes it as a
  `ServerConnection.Sidecar` in `packages/desktop/src/renderer/index.tsx`.

## Gaps

1. No Codex-compatible JSON-RPC transport exists in SoryCode. There is no
   app-server route, stdio mode, Unix socket proxy, JSON-RPC dispatcher,
   connection-scoped initialize gate, or notification opt-out.

2. SoryCode has OpenAPI/typed HTTP APIs, but no generated Codex app-server
   TypeScript/JSON-schema artifact and no `ClientRequest` / `ServerNotification`
   compatibility layer.

3. The data model is close but not isomorphic. SoryCode has
   session/message/part plus v2 projected messages; Codex requires
   thread/turn/item, active thread status, turn IDs, item streaming deltas, and
   persisted thread goal/memory/name metadata semantics.

4. Event names and payloads differ. Existing SSE bus events are useful source
   material, but they are not enough to expose Codex item lifecycle,
   command/file delta, request approval, realtime, and thread status
   notifications without a mapper.

5. Several Codex utilities are absent or only partial in SoryCode:
   filesystem write/copy/remove/watch as app-server RPC, `command/exec`,
   process spawn, plugin/marketplace/app list parity, skills/hooks list parity,
   config requirements, external-agent import, account login/rate limits,
   feedback upload, Windows sandbox setup, and remote control.

6. Desktop architecture is different by design. SoryCode desktop embeds a local
   HTTP server sidecar and app UI; Codex desktop clients speak app-server
   JSON-RPC to a CLI daemon/control socket. Replacing the desktop sidecar would
   be high risk and is not required for a compatibility layer.

## Implantation Order

1. Define the compatibility boundary without exposing it.
   Add `packages/sorycode/src/codex-app-server/protocol.ts` for JSON-RPC frame
   schemas and the first supported method union, plus
   `packages/sorycode/src/codex-app-server/mapper.ts` for
   `Session.Info` / `MessageV2` / `SessionMessage` to Codex
   `Thread` / `Turn` / `Item` projections. Keep this read-only and test it
   before adding transport.

2. Add a minimal dispatcher and initialize gate.
   Add `packages/sorycode/src/codex-app-server/dispatcher.ts` with
   `initialize`, `thread/list`, `thread/read`, `thread/loaded/list`,
   `model/list`, `config/read`, and explicit unsupported-method errors. This
   can call existing services from `Session`, `SessionV2`, `Provider`, `Config`,
   and `MCP` without changing their contracts.

3. Expose a local experimental WebSocket route.
   Add `packages/sorycode/src/server/routes/instance/httpapi/handlers/app-server.ts`
   as a raw route following the PTY route pattern in `handlers/pty.ts`. Register
   it explicitly in `server.ts`. Do not add stdio, daemon, Unix socket, or
   desktop wiring until the dispatcher semantics are stable.

4. Map write-side conversation operations.
   Implement `thread/start` through `SessionShare.create` or `Session.Service`,
   `thread/fork` through `session.fork`, `turn/start` through
   `SessionPrompt.prompt` / `promptAsync`, and `turn/interrupt` through
   `SessionPrompt.cancel`. Translate existing bus/EventV2 updates into the
   smallest useful Codex notifications.

5. Add permissions and streaming fidelity.
   Map SoryCode permission requests from `Permission.Service` and session events
   to Codex approval/server-request notifications. Only then add
   `item/*`, assistant delta, command output, file diff, and status-change
   notifications.

6. Add utility RPCs only where SoryCode already has safe service boundaries.
   Start with read-only file APIs from `File.Service`, MCP status/OAuth from
   `MCP.Service`, and config/provider/model reads. Defer filesystem writes,
   `command/exec`, process spawn, marketplace/plugins/apps, remote control, and
   Windows sandbox until their security and product semantics are explicitly
   matched.

7. Consider CLI/desktop integration last.
   If external Codex clients need it, add a SoryCode CLI entry that starts the
   JSON-RPC route or proxies stdio to it. Keep
   `packages/desktop/src/main/server.ts` and the sidecar HTTP flow unchanged
   unless the desktop product explicitly chooses to consume the compatibility
   protocol itself.

## Exact Files

Primary SoryCode files for a first implementation:

- `packages/sorycode/src/codex-app-server/protocol.ts`
- `packages/sorycode/src/codex-app-server/mapper.ts`
- `packages/sorycode/src/codex-app-server/dispatcher.ts`
- `packages/sorycode/src/server/routes/instance/httpapi/handlers/app-server.ts`
- `packages/sorycode/src/server/routes/instance/httpapi/server.ts`
- `packages/sorycode/src/session/session.ts`
- `packages/sorycode/src/session/message-v2.ts`
- `packages/sorycode/src/session/prompt.ts`
- `packages/sorycode/src/session/status.ts`
- `packages/sorycode/src/event-v2-bridge.ts`
- `packages/sorycode/src/bus/bus-event.ts`

Reference-only files for current parity mapping:

- `packages/sorycode/src/server/routes/instance/httpapi/api.ts`
- `packages/sorycode/src/server/routes/instance/httpapi/groups/session.ts`
- `packages/sorycode/src/server/routes/instance/httpapi/handlers/session.ts`
- `packages/sorycode/src/server/routes/instance/httpapi/groups/v2/session.ts`
- `packages/sorycode/src/server/routes/instance/httpapi/handlers/v2/session.ts`
- `packages/sorycode/src/server/routes/instance/httpapi/groups/v2/message.ts`
- `packages/sorycode/src/server/routes/instance/httpapi/groups/file.ts`
- `packages/sorycode/src/server/routes/instance/httpapi/groups/mcp.ts`
- `packages/sorycode/src/server/routes/instance/httpapi/groups/permission.ts`
- `packages/sorycode/src/server/routes/instance/httpapi/groups/config.ts`
- `packages/sorycode/src/server/routes/instance/httpapi/groups/provider.ts`
- `packages/sorycode/src/server/routes/instance/httpapi/groups/v2/model.ts`
- `packages/sorycode/src/server/routes/instance/httpapi/groups/v2/provider.ts`
- `packages/desktop/src/main/server.ts`
- `packages/desktop/src/main/index.ts`
- `packages/desktop/src/renderer/index.tsx`
- `packages/desktop/src/preload/index.ts`

## Blockers

- Decide whether the goal is full Codex wire compatibility or a small
  compatibility subset for desktop/IDE clients. Full compatibility includes
  many under-development and experimental methods.
- Define the persistent ID mapping between SoryCode session/message/part IDs and
  Codex thread/turn/item IDs before exposing resume/fork/read behavior.
- Define the security model for Codex filesystem write, command exec, and
  process spawn methods. Mapping them directly would bypass parts of the
  existing SoryCode permission UX.
- Stabilize event mapping. `EventV2Bridge` is explicitly temporary, so the
  app-server adapter should not depend on legacy bus payloads as its long-term
  protocol boundary.
- Do not implement daemon/proxy/desktop replacement until the JSON-RPC
  dispatcher is proven against the existing HTTP services.

## Small obvious patches

No isolated code fix was obvious from this architecture pass. The lowest-risk
next code change is the read-only mapper/protocol skeleton with tests, not a
transport or desktop rewrite.
