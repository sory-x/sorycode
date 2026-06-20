export * from "./client.js"
export * from "./server.js"

import { createSorycodeClient } from "./client.js"
import { createSorycodeServer } from "./server.js"
import type { ServerOptions } from "./server.js"

export * as data from "./data.js"

export async function createSorycode(options?: ServerOptions) {
  const server = await createSorycodeServer({
    ...options,
  })

  const client = createSorycodeClient({
    baseUrl: server.url,
  })

  return {
    client,
    server,
  }
}
