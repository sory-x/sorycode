import { sentryVitePlugin } from "@sentry/vite-plugin"
import { defineConfig } from "vite"
import appPlugin from "@sorycode-ai/app/vite"

const channel = (() => {
  const raw = process.env.SORYCODE_CHANNEL
  if (raw === "dev" || raw === "beta" || raw === "prod") return raw
  return "dev"
})()

const sentry =
  process.env.SENTRY_AUTH_TOKEN && process.env.SENTRY_ORG && process.env.SENTRY_PROJECT
    ? sentryVitePlugin({
        authToken: process.env.SENTRY_AUTH_TOKEN,
        org: process.env.SENTRY_ORG,
        project: process.env.SENTRY_PROJECT,
        telemetry: false,
        release: {
          name: process.env.SENTRY_RELEASE ?? process.env.VITE_SENTRY_RELEASE,
        },
        sourcemaps: {
          assets: "./dist-tauri/**",
          filesToDeleteAfterUpload: "./dist-tauri/**/*.map",
        },
      })
    : false

export default defineConfig({
  plugins: [appPlugin, sentry],
  publicDir: "../../../app/public",
  root: "src/renderer",
  define: {
    "import.meta.env.VITE_SORYCODE_CHANNEL": JSON.stringify(channel),
    "import.meta.env.SORYCODE_CHANNEL": JSON.stringify(channel),
  },
  server: {
    host: "0.0.0.0",
    strictPort: true,
    port: 1420,
  },
  build: {
    outDir: "../../dist-tauri",
    emptyOutDir: true,
    sourcemap: true,
    rollupOptions: {
      input: {
        main: "src/renderer/index.html",
        loading: "src/renderer/loading.html",
      },
    },
  },
})
