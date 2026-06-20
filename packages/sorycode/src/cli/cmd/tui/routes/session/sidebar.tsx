import { useProject } from "@tui/context/project"
import { useSync } from "@tui/context/sync"
import { createMemo, For, Show } from "solid-js"
import { useTheme } from "../../context/theme"
import { useTuiConfig } from "../../context/tui-config"
import { InstallationChannel, InstallationVersion } from "@sorycode-ai/core/installation/version"
import { TuiPluginRuntime } from "@/cli/cmd/tui/plugin/runtime"
import * as Subagent from "@sorycode-ai/core/subagent"

import { getScrollAcceleration } from "../../util/scroll"
import { WorkspaceLabel } from "../../component/workspace-label"

export function Sidebar(props: { sessionID: string; overlay?: boolean }) {
  const project = useProject()
  const sync = useSync()
  const { theme } = useTheme()
  const tuiConfig = useTuiConfig()
  const session = createMemo(() => sync.session.get(props.sessionID))
  const subagents = createMemo(() => {
    const id = session()?.id
    if (!id) return []
    return Subagent.childSessions(sync.data.session, id)
      .toSorted((a, b) => {
        const active =
          Number(Subagent.sessionActive(sync.data.session_status[b.id])) -
          Number(Subagent.sessionActive(sync.data.session_status[a.id]))
        if (active !== 0) return active
        return b.time.updated - a.time.updated
      })
      .map((item) => ({
        session: item,
        status: Subagent.sessionStatusLabel(sync.data.session_status[item.id]),
        active: Subagent.sessionActive(sync.data.session_status[item.id]),
        blockers: (sync.data.permission[item.id]?.length ?? 0) + (sync.data.question[item.id]?.length ?? 0),
        tools: Subagent.runningToolCount(sync.data.message[item.id] ?? [], sync.data.part),
        lastMessage: Subagent.lastMessage(sync.data.message[item.id] ?? [], sync.data.part),
      }))
  })
  const workspace = () => {
    const workspaceID = session()?.workspaceID
    if (!workspaceID) return
    return project.workspace.get(workspaceID)
  }
  const scrollAcceleration = createMemo(() => getScrollAcceleration(tuiConfig))

  return (
    <Show when={session()}>
      <box
        backgroundColor={theme.backgroundPanel}
        width={42}
        height="100%"
        paddingTop={1}
        paddingBottom={1}
        paddingLeft={2}
        paddingRight={2}
        position={props.overlay ? "absolute" : "relative"}
      >
        <scrollbox
          flexGrow={1}
          scrollAcceleration={scrollAcceleration()}
          verticalScrollbarOptions={{
            trackOptions: {
              backgroundColor: theme.background,
              foregroundColor: theme.borderActive,
            },
          }}
        >
          <box flexShrink={0} gap={1} paddingRight={1}>
            <TuiPluginRuntime.Slot
              name="sidebar_title"
              mode="single_winner"
              session_id={props.sessionID}
              title={session()!.title}
              share_url={session()!.share?.url}
            >
              <box paddingRight={1}>
                <text fg={theme.text}>
                  <b>{session()!.title}</b>
                </text>
                <Show when={InstallationChannel !== "latest"}>
                  <text fg={theme.textMuted}>{props.sessionID}</text>
                </Show>
                <Show when={session()!.workspaceID}>
                  <text fg={theme.textMuted}>
                    <Show
                      when={workspace()}
                      fallback={<WorkspaceLabel type="unknown" name={session()!.workspaceID!} status="error" icon />}
                    >
                      {(item) => (
                        <WorkspaceLabel
                          type={item().type}
                          name={item().name}
                          status={project.workspace.status(item().id) ?? "error"}
                          icon
                        />
                      )}
                    </Show>
                  </text>
                </Show>
                <Show when={session()!.share?.url}>
                  <text fg={theme.textMuted}>{session()!.share!.url}</text>
                </Show>
                <Show when={subagents().length > 0}>
                  <box paddingTop={1} flexDirection="column" gap={1}>
                    <text fg={theme.textMuted}>
                      <b>Subagents</b> {subagents().filter((item) => item.active).length}/{subagents().length} active
                    </text>
                    <For each={subagents()}>
                      {(item) => (
                        <box flexDirection="column">
                          <text fg={item.active ? theme.text : theme.textMuted} wrapMode="none" truncate>
                            <span style={{ fg: item.active ? theme.warning : theme.textMuted }}>
                              {item.active ? "◔" : "●"}
                            </span>{" "}
                            <b>{Subagent.sessionLabel(item.session)}</b>
                          </text>
                          <text fg={theme.textMuted} wrapMode="none" truncate>
                            {item.status}
                            {item.session.model ? ` · ${item.session.model.providerID}/${item.session.model.id}` : ""}
                          </text>
                          <Show when={item.blockers > 0 || item.tools > 0}>
                            <text fg={item.blockers > 0 ? theme.warning : theme.textMuted} wrapMode="none" truncate>
                              {[
                                item.blockers > 0 ? `${item.blockers} waiting` : undefined,
                                item.tools > 0 ? `${item.tools} tools` : undefined,
                              ]
                                .filter((value): value is string => !!value)
                                .join(" · ")}
                            </text>
                          </Show>
                          <Show when={item.lastMessage}>
                            <text fg={theme.textMuted} wrapMode="none" truncate>
                              {item.lastMessage}
                            </text>
                          </Show>
                        </box>
                      )}
                    </For>
                  </box>
                </Show>
              </box>
            </TuiPluginRuntime.Slot>
            <TuiPluginRuntime.Slot name="sidebar_content" session_id={props.sessionID} />
          </box>
        </scrollbox>

        <box flexShrink={0} gap={1} paddingTop={1}>
          <TuiPluginRuntime.Slot name="sidebar_footer" mode="single_winner" session_id={props.sessionID}>
            <text fg={theme.textMuted}>
              <span style={{ fg: theme.success }}>•</span> <b>Sory</b>
              <span style={{ fg: theme.text }}>
                <b>Code</b>
              </span>{" "}
              <span>{InstallationVersion}</span>
            </text>
          </TuiPluginRuntime.Slot>
        </box>
      </box>
    </Show>
  )
}
