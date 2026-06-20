import type { Provider } from "@sorycode-ai/sdk/v2"
import { providerDisplayName } from "./provider-label"

export function index(list: Provider[] | undefined) {
  return new Map((list ?? []).map((item) => [item.id, item] as const))
}

export function get(list: Provider[] | ReadonlyMap<string, Provider> | undefined, providerID: string, modelID: string) {
  const provider =
    list instanceof Map
      ? list.get(providerID)
      : Array.isArray(list)
        ? list.find((item) => item.id === providerID)
        : undefined
  return provider?.models[modelID]
}

export function name(
  list: Provider[] | ReadonlyMap<string, Provider> | undefined,
  providerID: string,
  modelID: string,
) {
  const model = get(list, providerID, modelID)
  const label = model?.name ?? modelID
  if (providerID !== "opencode") return label
  return `${label} · ${providerDisplayName(providerID, undefined)}`
}
