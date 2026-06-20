import { $ } from "bun"
import path from "path"
import { fileURLToPath } from "url"

const dir = path.dirname(fileURLToPath(import.meta.url))
const sorycode = path.resolve(dir, "../../sorycode")

await $`bun ./scripts/copy-icons.ts ${process.env.SORYCODE_CHANNEL ?? "dev"}`

if (await Bun.file(path.join(sorycode, "dist/node/node.js")).exists()) {
  console.log("Using existing SoryCode node build")
  process.exit(0)
}

const build = $`bun script/build-node.ts`.cwd(sorycode)
if (await Bun.file(path.join(sorycode, "../core/src/models-snapshot.js")).exists()) {
  await build.env({
    ...process.env,
    SORYCODE_SKIP_GENERATE: "1",
  })
} else {
  await build
}
