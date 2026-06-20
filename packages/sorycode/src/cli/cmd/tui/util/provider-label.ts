export function providerDisplayName(providerID: string, fallback: string | undefined) {
  if (providerID === "opencode") return "SoryCode"
  return fallback ?? providerID
}
