/**
 * Application-wide constants and configuration
 */
export const config = {
  // Base URL
  baseUrl: "https://sorycode.ai",

  // GitHub
  github: {
    repoUrl: "https://github.com/sorycode-ai/sorycode",
    starsFormatted: {
      compact: "160K",
      full: "160,000",
    },
  },

  // Social links
  social: {
    twitter: "https://x.com/sorycode",
    discord: "https://discord.gg/sorycode",
  },

  // Static stats (used on landing page)
  stats: {
    contributors: "900",
    commits: "13,000",
    monthlyUsers: "7.5M",
  },
} as const
