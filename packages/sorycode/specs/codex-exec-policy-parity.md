# Codex exec policy parity

## Scope

This note maps the Codex sandbox, exec-policy, and network-proxy protections to
the current SoryCode permission and shell execution model. It is based on:

- `compare-projets-differents/codex-main/docs/sandbox.md`
- `compare-projets-differents/codex-main/docs/execpolicy.md`
- `compare-projets-differents/codex-main/codex-rs/execpolicy/README.md`
- `compare-projets-differents/codex-main/codex-rs/network-proxy/README.md`
- `packages/sorycode/src/permission/*`
- `packages/sorycode/src/tool/shell.ts`
- `packages/sorycode/src/shell/shell.ts`

The two Codex docs under `docs/` currently delegate to external product docs;
the concrete implementation details available in this checkout are in the Rust
README files.

## Codex protections

### Sandbox and approvals

- Codex exposes sandboxing and approval behavior as a first-class security
  boundary, documented separately from tool prompts.
- The sandbox is meant to constrain filesystem and network reachability before
  command-specific approvals are considered.
- Approval prompts can be backed by reusable exec-policy prefix rules instead
  of only ad hoc tool-name permissions.

### Exec policy

- Policies are defined as ordered `prefix_rule(...)` entries over tokenized
  commands.
- A rule has a `pattern`, `decision` (`allow`, `prompt`, or `forbidden`), an
  optional `justification`, and optional `match` / `not_match` examples that
  are validated at policy load time.
- Pattern elements can include alternatives, so one rule can match several
  equivalent prefixes without broad wildcard strings.
- All matching rules are returned, and the effective decision is the strictest
  one: `forbidden` wins over `prompt`, which wins over `allow`.
- No match returns no decision, allowing the caller to apply its fallback.
- Absolute executable paths can fall back to basename rules when host executable
  resolution is enabled.
- `host_executable(name = ..., paths = [...])` restricts which absolute paths
  may resolve through a basename rule.
- The CLI can check one or more rules files and prints structured JSON with
  matched prefixes, effective decision, optional resolved executable, and
  optional justification.

### Network proxy

- Codex can run a local HTTP proxy and SOCKS5 proxy to enforce network policy
  out of process.
- Network policy is allowlist-first. If there are no allowed domains,
  requests are blocked until an allowlist is configured.
- Domain policy supports exact hosts plus scoped wildcards like
  `*.example.com` and `**.example.com`; global `*` is rejected by default.
- Deny entries always override allow entries.
- Local/private network access is blocked by default unless explicitly allowed.
  Hostnames resolving to local/private IPs are still blocked even when the name
  is allowlisted.
- Limited mode allows only `GET`, `HEAD`, and `OPTIONS`; HTTPS `CONNECT` cannot
  enforce method policy without MITM and is blocked in limited mode.
- Listener safety clamps non-loopback proxy binds unless an explicit dangerous
  option is enabled.
- Unix socket proxying is macOS-only, allowlisted by path unless a dangerous
  all-sockets option is enabled, and still clamps listeners to loopback.
- A policy-decider hook can use command / exec-policy context to override
  allowlist misses, but explicit denies and local/private blocks still win.
- Structured audit events report decisions without logging full URL paths or
  queries.

## SoryCode equivalents

### Permission engine

- SoryCode has a generic rule shape:
  `{ permission, pattern, action: "allow" | "deny" | "ask" }`.
- Config supports known permission keys such as `bash`, `external_directory`,
  `webfetch`, `websearch`, `repo_clone`, `browser`, `read`, and `edit`, with
  custom keys allowed by the rest schema.
- `Permission.evaluate` merges configured and session-approved rulesets and
  uses the last matching rule via wildcard matching.
- `Permission.ask` blocks on interactive user approval when any requested
  pattern evaluates to `ask`, rejects immediately on `deny`, and skips prompts
  when all patterns are allowed.
- `always` approvals are stored in per-project runtime state and can resolve
  pending requests in the same session.
- Bash reusable approvals are filtered by `PermissionExecPolicy`: broad
  prefixes such as `python -c`, shell launchers, `env`, `sudo`, and dangerous
  command families such as `rm`, `chmod`, `kill`, `dd`, `mount`, and `mkfs` are
  not persisted as safe "always" rules.
- Policy reporting flags empty policies, unknown permission keys, unscoped
  high-risk allows, risky bash prefix allows, and possibly shadowed rules.

### Shell tool

- The shell tool parses Bash and PowerShell commands with tree-sitter before
  execution.
- It extracts command nodes, records non-`cd` commands as `bash` permission
  patterns, and derives reusable `always` candidates through `BashArity`.
- It identifies filesystem-touching commands (`rm`, `cp`, `mv`, `mkdir`,
  `touch`, `chmod`, `chown`, `cat`, PowerShell file commands, and common cmd
  commands) and asks for `external_directory` when path arguments resolve
  outside the project directory.
- Workdirs outside the project also trigger `external_directory`.
- PowerShell path handling covers environment variables, FileSystem providers,
  drive-relative paths, switches expecting paths, and common dynamic-expression
  avoidance.
- Shell execution uses an acceptable configured shell; `fish` and `nu` are
  marked unacceptable for the default safe shell path.
- Bash and zsh execution source user rc files before evaluating the command.
- Commands run in a PTY path by default with timeout handling, abort handling,
  output truncation, and background PTY detection.
- Process tree cleanup exists in `src/shell/shell.ts` for non-Windows process
  groups and Windows `taskkill`.

### Network-facing tools

- `webfetch`, `websearch`, and `repo_clone` each request tool-level permission
  before network activity.
- `webfetch` restricts URLs to `http://` or `https://`, asks on the full URL,
  applies a timeout, and caps response size to 5 MB.
- `websearch` asks on the search query and then calls the selected provider.
- `repo_clone` validates repository references and optional branches, asks on
  the repository label, and clones/fetches through the repository cache.

## Priority gaps

1. Add a command-token exec policy layer for `bash` decisions.
   SoryCode currently uses wildcard string patterns over source snippets plus
   `BashArity` for reusable approval suggestions. It does not have Codex-style
   tokenized prefix rules with alternatives, validated examples, strictest
   decision aggregation, or structured matched-rule output.

2. Add host executable resolution controls.
   SoryCode chooses an acceptable shell, but permission checks do not resolve
   command executable paths, distinguish `/usr/bin/git` from `git`, or constrain
   basename fallback through a `host_executable` allowlist.

3. Separate non-persistable approvals from executable policy decisions.
   `PermissionExecPolicy` filters dangerous `always` suggestions, but the same
   command can still be approved once through the normal `bash` permission
   prompt. Codex has a stronger `forbidden` decision that can reject before a
   user prompt.

4. Revisit rule precedence semantics.
   SoryCode uses last matching rule wins. Codex collects all prefix matches and
   applies the strictest decision. Strictest aggregation would reduce accidental
   weakening by later broad allows.

5. Add a network egress policy boundary.
   SoryCode network tools have tool-level prompts, but there is no local
   allowlist/denylist proxy enforcing domains, private IP blocking, method
   limits, SOCKS/HTTP proxying, listener clamp behavior, or DNS local/private
   checks across all subprocess and tool network traffic.

6. Model limited/read-only network mode.
   Read-only agents can still use `webfetch` and `websearch`, but SoryCode does
   not enforce method-level restrictions for arbitrary network clients or shell
   commands.

7. Add network audit events with low-cardinality fields.
   SoryCode has permission events, metadata updates, and logs, but no structured
   per-request network policy decision audit equivalent that omits URL
   path/query data.

8. Connect shell approvals to network policy.
   Codex's network proxy can receive command and exec-policy hints. SoryCode has
   no place to say "this approved `curl` command may reach only these domains"
   because shell network traffic is not mediated.

9. Define an OS sandbox story for subprocesses.
   The inspected SoryCode shell path prompts before execution and detects some
   external filesystem paths, but it does not provide a filesystem/network OS
   sandbox boundary for commands that pass permission checks or evade static
   path extraction through dynamic shell behavior.

## Tests to add

- Exec-policy parser/evaluator tests for tokenized prefix matching, alternative
  tokens, no-match behavior, strictest decision aggregation, and structured
  matched-rule output.
- Policy load validation tests where `match` examples must match and
  `not_match` examples must not match.
- Host executable tests for exact absolute-path matching, basename fallback
  disabled/enabled, allowed absolute paths, and rejected unlisted paths.
- Permission precedence tests comparing current last-match behavior with the
  desired strictest-decision behavior before changing runtime semantics.
- Shell permission tests showing that a forbidden command family is rejected
  without an interactive prompt once executable policy exists.
- Regression tests for non-persistable bash approvals to keep broad/dangerous
  `always` patterns out of project approvals.
- Network policy tests for allowlist-first blocking, deny-over-allow,
  `*.example.com` versus `**.example.com`, rejection of global `*` by default,
  and local/private IP blocking.
- Limited-mode tests allowing `GET`, `HEAD`, and `OPTIONS`, while blocking
  mutating methods and HTTPS `CONNECT` without MITM.
- Proxy listener tests for loopback clamping and explicit dangerous opt-in.
- Shell-network integration tests proving subprocess traffic is mediated by the
  proxy environment and that explicit deny still wins over an exec-policy
  network override.
- Audit tests verifying network decisions emit structured events without full
  URL path/query data.
- Existing shell permission tests should stay in `packages/sorycode/test/tool`
  and new type checks should be run from `packages/sorycode` with
  `bun typecheck`, not from the repository root.

## Small obvious patches

No implementation patch is obvious from this comparison without first choosing
the target architecture. The lowest-risk next code change is a standalone
exec-policy evaluator module with tests, wired into `ShellTool.collect` only
after its decision shape is stable.
