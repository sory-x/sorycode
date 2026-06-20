declare global {
  const SORYCODE_VERSION: string
  const SORYCODE_CHANNEL: string
}

export const InstallationVersion = typeof SORYCODE_VERSION === "string" ? SORYCODE_VERSION : "local"
export const InstallationChannel = typeof SORYCODE_CHANNEL === "string" ? SORYCODE_CHANNEL : "local"
export const InstallationLocal = InstallationChannel === "local"
