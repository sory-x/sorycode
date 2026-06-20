import type { AssistantMessage } from "@sorycode-ai/sdk/v2"
import type { TuiPlugin, TuiPluginApi } from "@sorycode-ai/plugin/tui"
import type { InternalTuiPlugin } from "../../plugin/internal"
import { createMemo } from "solid-js"

const id = "internal:sidebar-context"

const money = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
})

const number = new Intl.NumberFormat("en-US")

function meter(value: number | null) {
  const width = 16
  const filled = Math.max(0, Math.min(width, Math.round(((value ?? 0) / 100) * width)))
  return "█".repeat(filled) + "░".repeat(width - filled)
}

function View(props: { api: TuiPluginApi; session_id: string }) {
  const theme = () => props.api.theme.current
  const msg = createMemo(() => props.api.state.session.messages(props.session_id))
  const session = createMemo(() => props.api.state.session.get(props.session_id))
  const cost = createMemo(() => session()?.cost ?? 0)

  const state = createMemo(() => {
    const assistant = msg().filter((item): item is AssistantMessage => item.role === "assistant")
    const last = assistant.findLast((item) => item.tokens.output > 0)
    const totals = assistant.reduce(
      (sum, item) => {
        sum.input += item.tokens.input
        sum.output += item.tokens.output
        sum.reasoning += item.tokens.reasoning
        sum.cache += item.tokens.cache.read + item.tokens.cache.write
        return sum
      },
      { input: 0, output: 0, reasoning: 0, cache: 0 },
    )
    if (!last) {
      return {
        totals,
        context: 0,
        contextLimit: 0,
        percent: null,
      }
    }

    const context =
      last.tokens.input + last.tokens.output + last.tokens.reasoning + last.tokens.cache.read + last.tokens.cache.write
    const model = props.api.state.provider.find((item) => item.id === last.providerID)?.models[last.modelID]
    return {
      totals,
      context,
      contextLimit: model?.limit.context ?? 0,
      percent: model?.limit.context ? Math.round((context / model.limit.context) * 100) : null,
    }
  })
  const tone = createMemo(() => {
    if ((state().percent ?? 0) >= 90) return theme().error
    if ((state().percent ?? 0) >= 70) return theme().warning
    return theme().primary
  })

  return (
    <box gap={1} paddingTop={1}>
      <text fg={theme().textMuted}>
        <b>SoryCode usage</b>
      </text>
      <box paddingLeft={1} paddingRight={1} paddingTop={1} paddingBottom={1} backgroundColor={theme().background}>
        <box flexDirection="row" justifyContent="space-between">
          <text fg={theme().textMuted}>context</text>
          <text fg={tone()}>{state().percent ?? 0}%</text>
        </box>
        <text fg={tone()}>{meter(state().percent)}</text>
        <text fg={theme().text}>
          {number.format(state().context)}
          <span style={{ fg: theme().textMuted }}>
            {" / "}
            {state().contextLimit > 0 ? number.format(state().contextLimit) : "unknown"}
          </span>
        </text>
      </box>
      <box flexDirection="row" gap={1}>
        <Metric label="inp" value={number.format(state().totals.input)} api={props.api} />
        <Metric label="out" value={number.format(state().totals.output)} api={props.api} />
      </box>
      <box flexDirection="row" gap={1}>
        <Metric label="reason" value={number.format(state().totals.reasoning)} api={props.api} />
        <Metric label="cache" value={number.format(state().totals.cache)} api={props.api} />
      </box>
      <box paddingLeft={1} paddingRight={1} backgroundColor={theme().background}>
        <text fg={theme().textMuted}>
          cost <span style={{ fg: theme().success }}>{money.format(cost())}</span>
        </text>
      </box>
    </box>
  )
}

function Metric(props: { api: TuiPluginApi; label: string; value: string }) {
  const theme = () => props.api.theme.current
  return (
    <box flexGrow={1} paddingLeft={1} paddingRight={1} backgroundColor={theme().background}>
      <text fg={theme().textMuted}>{props.label}</text>
      <text fg={theme().text}>{props.value}</text>
    </box>
  )
}

const tui: TuiPlugin = async (api) => {
  api.slots.register({
    order: 100,
    slots: {
      sidebar_content(_ctx, props) {
        return <View api={api} session_id={props.session_id} />
      },
    },
  })
}

const plugin: InternalTuiPlugin = {
  id,
  tui,
}

export default plugin
