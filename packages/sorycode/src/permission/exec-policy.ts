type BashPatternRisk = "safe" | "broad_prefix" | "dangerous"

const BANNED_PREFIX_SUGGESTIONS = new Set([
  "python3",
  "python3 -",
  "python3 -c",
  "python",
  "python -",
  "python -c",
  "py",
  "py -3",
  "pythonw",
  "pyw",
  "pypy",
  "pypy3",
  "git",
  "bash",
  "bash -lc",
  "sh",
  "sh -c",
  "sh -lc",
  "zsh",
  "zsh -lc",
  "/bin/zsh",
  "/bin/zsh -lc",
  "/bin/bash",
  "/bin/bash -lc",
  "pwsh",
  "pwsh -command",
  "pwsh -c",
  "powershell",
  "powershell -command",
  "powershell -c",
  "powershell.exe",
  "powershell.exe -command",
  "powershell.exe -c",
  "env",
  "node",
  "node -e",
  "perl",
  "perl -e",
  "ruby",
  "ruby -e",
  "php",
  "php -r",
  "lua",
  "lua -e",
  "osascript",
])

const DANGEROUS_PREFIXES = new Set([
  "apt",
  "apt-get",
  "chattr",
  "rm",
  "rmdir",
  "del",
  "erase",
  "rd",
  "remove-item",
  "chmod",
  "chown",
  "dd",
  "dnf",
  "flatpak",
  "iptables",
  "kill",
  "killall",
  "mkfs",
  "mount",
  "pacman",
  "reboot",
  "service",
  "shutdown",
  "snap",
  "sudo",
  "systemctl",
  "umount",
  "ufw",
  "yum",
  "zypper",
])

const MUTATING_PACKAGE_PREFIXES = new Set([
  "brew install",
  "brew uninstall",
  "brew upgrade",
  "bun add",
  "bun install",
  "bun pm pack",
  "bun publish",
  "bun remove",
  "bun update",
  "cargo add",
  "cargo install",
  "composer require",
  "composer remove",
  "deno install",
  "go get",
  "go install",
  "npm install",
  "npm publish",
  "npm uninstall",
  "npm update",
  "pip install",
  "pip uninstall",
  "pipenv install",
  "pnpm add",
  "pnpm install",
  "pnpm publish",
  "pnpm remove",
  "pnpm update",
  "poetry add",
  "poetry remove",
  "rustup update",
  "volta install",
  "yarn add",
  "yarn install",
  "yarn publish",
  "yarn remove",
  "yarn upgrade",
])

export function bashPatternRisk(pattern: string): BashPatternRisk {
  const prefix = bashAlwaysPrefix(pattern)
  if (!prefix) return "safe"
  if (DANGEROUS_PREFIXES.has(prefix.split(" ")[0] ?? "")) return "dangerous"
  if (BANNED_PREFIX_SUGGESTIONS.has(prefix)) return "broad_prefix"
  if (MUTATING_PACKAGE_PREFIXES.has(prefix)) return "broad_prefix"
  return "safe"
}

export function shouldPersistAlwaysPattern(permission: string, pattern: string) {
  if (permission !== "bash") return true
  return bashPatternRisk(pattern) === "safe"
}

export function filterPersistableAlwaysPatterns(permission: string, patterns: ReadonlyArray<string>) {
  return patterns.filter((pattern) => shouldPersistAlwaysPattern(permission, pattern))
}

function bashAlwaysPrefix(pattern: string) {
  if (!pattern.endsWith(" *")) return
  return pattern.slice(0, -2).trim().toLowerCase()
}

export * as PermissionExecPolicy from "./exec-policy"
