import type { ElectronAPI } from "../preload/types"

const storageKey = (name: string, key: string) => `sorycode:${name}:${key}`

async function invoke<T>(command: string, args?: Record<string, unknown>): Promise<T> {
  const mod = await import("@tauri-apps/api/core")
  return mod.invoke<T>(command, args)
}

function installTauriApi() {
  if (window.api) return

  const api: ElectronAPI = {
    killSidecar: () => invoke("kill_sidecar"),
    installCli: async () => "",
    awaitInitialization: () => invoke("await_initialization"),
    getWindowConfig: async () => ({ updaterEnabled: false }),
    consumeInitialDeepLinks: async () => [],
    getDefaultServerUrl: async () => localStorage.getItem(storageKey("sorycode.settings", "defaultServerUrl")),
    setDefaultServerUrl: async (url) => {
      const key = storageKey("sorycode.settings", "defaultServerUrl")
      if (url) localStorage.setItem(key, url)
      else localStorage.removeItem(key)
    },
    getWslConfig: async () => ({ enabled: false }),
    setWslConfig: async () => undefined,
    getDisplayBackend: async () => null,
    setDisplayBackend: async () => undefined,
    parseMarkdownCommand: async (markdown) => markdown,
    checkAppExists: async () => false,
    wslPath: async (path) => path,
    resolveAppPath: async () => null,
    storeGet: async (name, key) => localStorage.getItem(storageKey(name, key)),
    storeSet: async (name, key, value) => localStorage.setItem(storageKey(name, key), value),
    storeDelete: async (name, key) => localStorage.removeItem(storageKey(name, key)),
    storeClear: async (name) => {
      const prefix = `sorycode:${name}:`
      Object.keys(localStorage)
        .filter((key) => key.startsWith(prefix))
        .forEach((key) => localStorage.removeItem(key))
    },
    storeKeys: async (name) => {
      const prefix = `sorycode:${name}:`
      return Object.keys(localStorage)
        .filter((key) => key.startsWith(prefix))
        .map((key) => key.slice(prefix.length))
    },
    storeLength: async (name) => {
      const prefix = `sorycode:${name}:`
      return Object.keys(localStorage).filter((key) => key.startsWith(prefix)).length
    },
    getWindowCount: async () => 1,
    onSqliteMigrationProgress: () => () => undefined,
    onMenuCommand: () => () => undefined,
    onDeepLink: () => () => undefined,
    openDirectoryPicker: () => invoke("open_directory_picker"),
    openFilePicker: () => invoke("open_file_picker"),
    saveFilePicker: () => invoke("save_file_picker"),
    openLink: (url) => {
      void invoke("open_link", { url }).catch(() => window.open(url, "_blank", "noopener,noreferrer"))
    },
    openPath: (path, app) => invoke("open_path", { path, app }),
    readClipboardImage: async () => null,
    showNotification: (title, body) => {
      new Notification(title, { body })
    },
    getWindowFocused: async () => document.hasFocus(),
    setWindowFocus: () => invoke("set_window_focus"),
    showWindow: () => invoke("show_window"),
    relaunch: () => {
      void invoke("relaunch")
    },
    getZoomFactor: async () => 1,
    setZoomFactor: async () => undefined,
    setTitlebar: async () => undefined,
    loadingWindowComplete: () => undefined,
    runUpdater: async () => undefined,
    checkUpdate: async () => ({ updateAvailable: false }),
    installUpdate: async () => undefined,
    setBackgroundColor: (color) => invoke("set_background_color", { color }),
  }

  window.api = api
}

installTauriApi()
