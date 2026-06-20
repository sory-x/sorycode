import { DialogSelect } from "@tui/ui/dialog-select"
import { useRoute } from "@tui/context/route"
import { useSDK } from "@tui/context/sdk"
import { useSync } from "@tui/context/sync"
import { useToast } from "@tui/ui/toast"
import { errorMessage } from "@/util/error"

type DialogHandle = { clear: () => void }

export function DialogSubagent(props: { sessionID: string }) {
  const route = useRoute()
  const sdk = useSDK()
  const sync = useSync()
  const toast = useToast()
  const running = () => {
    const status = sync.data.session_status[props.sessionID]
    return !!status && status.type !== "idle"
  }

  return (
    <DialogSelect
      title="Subagent"
      options={[
        {
          title: "Open session",
          value: "subagent.view",
          description: "Inspect this subagent run",
          onSelect: (dialog: DialogHandle) => {
            route.navigate({
              type: "session",
              sessionID: props.sessionID,
            })
            dialog.clear()
          },
        },
        ...(running()
          ? [
              {
                title: "Stop subagent",
                value: "subagent.stop",
                description: "Abort the active subagent response",
                onSelect: (dialog: DialogHandle) => {
                  sdk.client.session
                    .abort({ sessionID: props.sessionID })
                    .then(() => toast.show({ message: "Stopped subagent", variant: "info" }))
                    .catch((error) => {
                      toast.show({
                        message: errorMessage(error),
                        variant: "error",
                      })
                    })
                  dialog.clear()
                },
              },
            ]
          : []),
        {
          title: "Close",
          value: "subagent.close",
          description: "Return to the current session",
          onSelect: (dialog: DialogHandle) => {
            dialog.clear()
          },
        },
      ]}
    />
  )
}
