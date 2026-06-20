import { createMemo } from "solid-js"
import { useLocal } from "@tui/context/local"
import { DialogSelect } from "@tui/ui/dialog-select"
import { useDialog } from "@tui/ui/dialog"
import { Locale } from "@/util/locale"

export function DialogAgent() {
  const local = useLocal()
  const dialog = useDialog()

  const options = createMemo(() =>
    local.agent.list().map((item) => {
      const mode = item.mode === "primary" ? "primary" : "subagent"
      return {
        value: item.name,
        title: Locale.titlecase(item.name),
        description: item.description,
        category: mode === "primary" ? "Primary agents" : "Subagents",
        footer: item.native ? "built-in" : mode,
        gutter: () => <text fg={local.agent.color(item.name)}>◆</text>,
      }
    }),
  )

  return (
    <DialogSelect
      title="Agents"
      placeholder="Search agents..."
      current={local.agent.current()?.name}
      options={options()}
      onSelect={(option) => {
        local.agent.set(option.value)
        dialog.clear()
      }}
    />
  )
}
