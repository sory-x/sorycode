const durableFacts = [
  "project identity, architecture, commands, workflows, conventions, and constraints",
  "stable user preferences that should apply again in future sessions",
  "recurring pitfalls or setup details an agent would likely miss without help",
]

export function rules(worktree: string) {
  return [
    `Long-lived memory rules:`,
    `- When the user asks you to remember something, update your memory, store a preference, or keep a durable project fact, persist it by editing markdown memory files with the edit/write tools. Do not only acknowledge it in chat.`,
    `- French memory requests count too: "garde ça", "mémorise", "mets ça dans ta mémoire", "sauvegarde ça", "rappelle-toi", and similar wording mean you should update memory when the fact is durable.`,
    `- When the user asks to inspect, improve, initialize, or consolidate memory, extract only durable facts: ${durableFacts.join("; ")}.`,
    `- Before adding memory, read the relevant existing memory files and consolidate with them. Update an existing matching rule instead of appending a near-duplicate.`,
    `- Prefer ${worktree}/SORYCODE.md for repo-wide SoryCode memory: team-shared architecture, conventions, commands, workflows, and project identity.`,
    `- If ${worktree}/SORY.md already exists and ${worktree}/SORYCODE.md does not, treat SORY.md as the SoryCode memory file and update it instead of creating a new file.`,
    `- Use a nearer subdirectory SORYCODE.md only when the fact is scoped to that subdirectory.`,
    `- If only AGENTS.md, GEMINI.md, or CLAUDE.md exists and it is clearly the active instruction file, update that file instead of creating duplicate memory.`,
    `- Use global/personal memory only for cross-project user preferences. Keep project-specific facts in this workspace.`,
    `- If the target tier is ambiguous, ask one short clarification before writing. Never duplicate the same fact across multiple memory files.`,
    `- Keep memory concise and durable. Do not store transient task status, one-off bug fixes, or conversation summaries.`,
  ]
}

export * as Memory from "./memory"
