import { usePaste } from "@opentui/solid"
import { onCleanup } from "solid-js"
import { useSDK } from "@tui/context/sdk"
import { useSorycodeKeymap } from "../../keymap"

export function ShellInputPrompt(props: {
  activePtyID?: string
  focused: () => boolean
  setFocused: (focused: boolean) => void
  onScroll?: (lines: number) => void
  onBackground?: () => void
  scrollPageSize?: number
}) {
  const sdk = useSDK()
  const keymap = useSorycodeKeymap()

  const scroll = (lines: number) => {
    props.onScroll?.(lines)
  }

  const scrollForSequence = (sequence: string) => {
    if (sequence === "\x1b[5~") return -(props.scrollPageSize ?? 10)
    if (sequence === "\x1b[6~") return props.scrollPageSize ?? 10
    if (sequence === "\x1b[1;2A" || sequence === "\x1b[a") return -1
    if (sequence === "\x1b[1;2B" || sequence === "\x1b[b") return 1
  }

  const stopRawIntercept = keymap.intercept(
    "raw",
    ({ sequence, stop }) => {
      if (!props.activePtyID) return

      if (!props.focused()) {
        if (sequence !== "\t") return
        stop()
        props.setFocused(true)
        return
      }

      if (sequence === "\x1b[Z") {
        stop()
        props.setFocused(false)
        return
      }

      if (sequence === "\x02") {
        stop()
        props.onBackground?.()
        return
      }

      const scrollLines = scrollForSequence(sequence)
      if (scrollLines) {
        stop()
        scroll(scrollLines)
        return
      }

      stop()
      void sdk.client.pty.write({ ptyID: props.activePtyID, data: sequence })
    },
    { priority: 10_000 },
  )

  const stopKeyIntercept = keymap.intercept(
    "key",
    ({ event, consume }) => {
      if (!props.activePtyID) return

      if (!props.focused()) {
        if (event.name !== "tab" || event.shift) return
        consume()
        props.setFocused(true)
        return
      }

      if (event.name === "tab" && event.shift) {
        consume()
        props.setFocused(false)
        return
      }

      if (event.ctrl && event.name === "b") {
        consume()
        props.onBackground?.()
        return
      }

      if (event.name === "pageup") {
        consume()
        scroll(-(props.scrollPageSize ?? 10))
        return
      }

      if (event.name === "pagedown") {
        consume()
        scroll(props.scrollPageSize ?? 10)
        return
      }

      if (event.shift && event.name === "up") {
        consume()
        scroll(-1)
        return
      }

      if (event.shift && event.name === "down") {
        consume()
        scroll(1)
        return
      }

      consume()
    },
    { priority: 10_000 },
  )

  onCleanup(() => {
    stopKeyIntercept()
    stopRawIntercept()
  })

  usePaste((event) => {
    if (!props.activePtyID || !props.focused()) return
    event.preventDefault()
    event.stopPropagation()
    void sdk.client.pty.write({ ptyID: props.activePtyID, data: new TextDecoder().decode(event.bytes) })
  })

  return null
}
