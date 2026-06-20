const stage = process.env.SST_STAGE || "dev"

export default {
  url: stage === "production" ? "https://sorycode.ai" : `https://${stage}.sorycode.ai`,
  console: stage === "production" ? "https://sorycode.ai/auth" : `https://${stage}.sorycode.ai/auth`,
  email: "contact@anoma.ly",
  socialCard: "https://social-cards.sst.dev",
  github: "https://github.com/sorycode-ai/sorycode",
  discord: "https://sorycode.ai/discord",
  headerLinks: [
    { name: "app.header.home", url: "/" },
    { name: "app.header.docs", url: "/docs/" },
  ],
}
