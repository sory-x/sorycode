// @ts-nocheck

import { SoryCode } from "@sorycode-ai/core"
import { ReadTool } from "@sorycode-ai/core/tools"

const sorycode = SoryCode.make({})

sorycode.tool.add(ReadTool)

sorycode.tool.add({
  name: "bash",
  schema: {
    type: "object",
    properties: {
      command: {
        type: "string",
        description: "The command to run.",
      },
    },
    required: ["command"],
  },
  execute(input, ctx) {},
})

sorycode.auth.add({
  provider: "openai",
  type: "api",
  value: process.env.OPENAI_API_KEY,
})

sorycode.agent.add({
  name: "build",
  permissions: [],
  model: {
    id: "gpt-5-5",
    provider: "openai",
    variant: "xhigh",
  },
})

const sessionID = await sorycode.session.create({
  agent: "build",
})

sorycode.subscribe((event) => {
  console.log(event)
})

await sorycode.session.prompt({
  sessionID,
  text: "hey what is up",
})

await sorycode.session.prompt({
  sessionID,
  text: "what is up with this",
  files: [
    {
      mime: "image/png",
      uri: "data:image/png;base64,xxxx",
    },
  ],
})

await sorycode.session.wait()

console.log(await sorycode.session.messages(sessionID))
