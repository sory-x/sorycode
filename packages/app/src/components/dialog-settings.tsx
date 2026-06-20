import { Component } from "solid-js"
import { Dialog } from "@sorycode-ai/ui/dialog"
import { Tabs } from "@sorycode-ai/ui/tabs"
import { Icon } from "@sorycode-ai/ui/icon"
import { useLanguage } from "@/context/language"
import { usePlatform } from "@/context/platform"
import { SettingsGeneral } from "./settings-general"
import { SettingsInterface } from "./settings-interface"
import { SettingsKeybinds } from "./settings-keybinds"
import { SettingsProviders } from "./settings-providers"
import { SettingsModels } from "./settings-models"
import {
  SettingsAIAgents,
  SettingsAutomation,
  SettingsControl,
  SettingsDebugLogs,
  SettingsInfrastructure,
} from "./settings-capabilities"

export const DialogSettings: Component = () => {
  const language = useLanguage()
  const platform = usePlatform()

  return (
    <Dialog size="x-large" transition>
      <Tabs orientation="vertical" variant="settings" defaultValue="general" class="h-full settings-dialog">
        <Tabs.List>
          <div class="flex flex-col justify-between h-full w-full">
            <div class="flex flex-col gap-3 w-full pt-3">
              <div class="flex flex-col gap-3">
                <div class="flex flex-col gap-1.5">
                  <Tabs.SectionTitle>{language.t("settings.section.desktop")}</Tabs.SectionTitle>
                  <div class="flex flex-col gap-1.5 w-full">
                    <Tabs.Trigger value="general">
                      <Icon name="sliders" />
                      {language.t("settings.tab.general")}
                    </Tabs.Trigger>
                    <Tabs.Trigger value="shortcuts">
                      <Icon name="keyboard" />
                      {language.t("settings.tab.shortcuts")}
                    </Tabs.Trigger>
                    <Tabs.Trigger value="interface">
                      <Icon name="window-cursor" />
                      {language.t("settings.interface.title")}
                    </Tabs.Trigger>
                    <Tabs.Trigger value="control">
                      <Icon name="status" />
                      {language.t("settings.control.title")}
                    </Tabs.Trigger>
                    <Tabs.Trigger value="automation">
                      <Icon name="terminal" />
                      {language.t("settings.automation.title")}
                    </Tabs.Trigger>
                  </div>
                </div>

                <div class="flex flex-col gap-1.5">
                  <Tabs.SectionTitle>{language.t("settings.section.server")}</Tabs.SectionTitle>
                  <div class="flex flex-col gap-1.5 w-full">
                    <Tabs.Trigger value="providers">
                      <Icon name="providers" />
                      {language.t("settings.providers.title")}
                    </Tabs.Trigger>
                    <Tabs.Trigger value="models">
                      <Icon name="models" />
                      {language.t("settings.models.title")}
                    </Tabs.Trigger>
                    <Tabs.Trigger value="ai-agents">
                      <Icon name="brain" />
                      {language.t("settings.aiAgents.title")}
                    </Tabs.Trigger>
                    <Tabs.Trigger value="infrastructure">
                      <Icon name="server" />
                      {language.t("settings.infrastructure.title")}
                    </Tabs.Trigger>
                    <Tabs.Trigger value="debug-logs">
                      <Icon name="warning" />
                      {language.t("settings.debugLogs.title")}
                    </Tabs.Trigger>
                  </div>
                </div>
              </div>
            </div>
            <div class="flex flex-col gap-1 pl-1 py-1 text-12-medium text-text-weak">
              <span>{language.t("app.name.desktop")}</span>
              <span class="text-11-regular">v{platform.version}</span>
            </div>
          </div>
        </Tabs.List>
        <Tabs.Content value="general" class="no-scrollbar">
          <SettingsGeneral />
        </Tabs.Content>
        <Tabs.Content value="shortcuts" class="no-scrollbar">
          <SettingsKeybinds />
        </Tabs.Content>
        <Tabs.Content value="interface" class="no-scrollbar">
          <SettingsInterface />
        </Tabs.Content>
        <Tabs.Content value="control" class="no-scrollbar">
          <SettingsControl />
        </Tabs.Content>
        <Tabs.Content value="automation" class="no-scrollbar">
          <SettingsAutomation />
        </Tabs.Content>
        <Tabs.Content value="providers" class="no-scrollbar">
          <SettingsProviders />
        </Tabs.Content>
        <Tabs.Content value="models" class="no-scrollbar">
          <SettingsModels />
        </Tabs.Content>
        <Tabs.Content value="ai-agents" class="no-scrollbar">
          <SettingsAIAgents />
        </Tabs.Content>
        <Tabs.Content value="infrastructure" class="no-scrollbar">
          <SettingsInfrastructure />
        </Tabs.Content>
        <Tabs.Content value="debug-logs" class="no-scrollbar">
          <SettingsDebugLogs />
        </Tabs.Content>
      </Tabs>
    </Dialog>
  )
}
