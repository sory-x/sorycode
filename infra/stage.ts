export const domain = (() => {
  if ($app.stage === "production") return "sorycode.ai"
  if ($app.stage === "dev") return "dev.sorycode.ai"
  return `${$app.stage}.dev.sorycode.ai`
})()

export const zoneID = "430ba34c138cfb5360826c4909f99be8"

new cloudflare.RegionalHostname("RegionalHostname", {
  hostname: domain,
  regionKey: "us",
  zoneId: zoneID,
})

export const shortDomain = (() => {
  if ($app.stage === "production") return "sorycd.ai"
  if ($app.stage === "dev") return "dev.sorycd.ai"
  return `${$app.stage}.dev.sorycd.ai`
})()
