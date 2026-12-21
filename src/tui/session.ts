import type {
  ConfigEntry,
  CredentialEntry,
  ProviderInfo,
  SessionInfo,
  SessionMessageInfo,
} from "@opencode/client"
import {
  BALANCE_TRACKED_PROVIDERS,
  TRACKED_PROVIDERS,
  trackedModel,
  type BalanceProviderID,
  type TokenUsage,
  type TrackedProviderID,
  type UsageRecord,
} from "../pricing.js"
import { isRecord } from "../utils.js"

/**
 * Everything the panel needs to know about configured providers and their
 * credentials. V2 keeps provider metadata, credentials and config documents in
 * separate APIs, so the view gathers them into one snapshot.
 */
export type ProviderSnapshot = {
  readonly providers: ReadonlyArray<ProviderInfo>
  readonly credentials: ReadonlyArray<CredentialEntry>
  readonly config?: ReadonlyArray<ConfigEntry>
  readonly legacyAuth?: unknown
}

/**
 * Normalized message shape used by the panel. V2 stores assistant metadata in
 * `model`, uses a `type` discriminator instead of `role`, and makes `tokens`
 * optional. Model switches are projected to user-like entries so OAuth panels
 * can still activate before the first assistant reply.
 */
export type LlmMessage = {
  readonly id: string
  readonly role: "assistant" | "user"
  readonly providerID: string
  readonly modelID: string
  readonly time: {
    readonly created?: number
    readonly completed?: number
  }
  readonly tokens?: TokenUsage
}

export function adaptMessage(message: SessionMessageInfo): LlmMessage | undefined {
  if (message.type === "assistant") {
    return {
      id: message.id,
      role: "assistant",
      providerID: message.model.providerID,
      modelID: message.model.id,
      time: { created: message.time.created, completed: message.time.completed },
      tokens: message.tokens,
    }
  }
  if (message.type === "user") {
    return {
      id: message.id,
      role: "user",
      providerID: "",
      modelID: "",
      time: { created: message.time.created },
    }
  }
  if (message.type === "model-switched") {
    return {
      id: message.id,
      role: "user",
      providerID: message.model.providerID,
      modelID: message.model.id,
      time: { created: message.time.created },
    }
  }
  return undefined
}

export function adaptMessages(messages: ReadonlyArray<SessionMessageInfo>): LlmMessage[] {
  return messages.flatMap((message) => {
    const adapted = adaptMessage(message)
    return adapted ? [adapted] : []
  })
}

export function providerIntegrationID(providers: ReadonlyArray<ProviderInfo>, providerID: string) {
  const provider = providers.find((item) => item.id === providerID)
  return provider?.integrationID ?? providerID
}

export function providerTokens(snapshot: ProviderSnapshot) {
  const result: Partial<Record<BalanceProviderID, string>> = {}
  for (const provider of BALANCE_TRACKED_PROVIDERS) {
    result[provider.id] = findProviderApiKey(snapshot, provider)
  }
  return result
}

export function activeTrackedProviders(messages: ReadonlyArray<LlmMessage>) {
  const ids = new Set<TrackedProviderID>()
  for (const item of messages) {
    const model = completedTrackedModel(item)
    if (model) ids.add(model.providerID)
  }
  return TRACKED_PROVIDERS.filter((item) => ids.has(item.id))
}

export function hasOpenAIOAuthProvider(snapshot: ProviderSnapshot) {
  if (hasOpenAIApiKeyProvider(snapshot)) return false
  if (credentialsFor(snapshot, "openai").some((item) => item.value.type === "oauth")) return true
  // Matches V1 behaviour: an active OpenAI provider without a visible API key
  // is treated as an OAuth connection even if credentials have not loaded yet.
  return snapshot.providers.some((item) => item.id === "openai")
}

export function hasCopilotOAuthProvider(snapshot: ProviderSnapshot) {
  if (hasProviderApiKey(snapshot, "github-copilot", [])) return false
  if (credentialsFor(snapshot, "github-copilot").some((item) => item.value.type === "oauth")) return true
  return snapshot.providers.some((item) => item.id === "github-copilot")
}

export function hasOpenAIApiKeyProvider(snapshot: ProviderSnapshot) {
  return hasProviderApiKey(snapshot, "openai", ["OPENAI_API_KEY"])
}

export function hasOpenAIUsage(messages: ReadonlyArray<LlmMessage>) {
  return messages.some((item) => item.providerID.toLowerCase() === "openai")
}

export function hasCopilotUsage(messages: ReadonlyArray<LlmMessage>) {
  return messages.some((item) => item.providerID.toLowerCase() === "github-copilot")
}

export function completedTrackedReplyKey(messages: ReadonlyArray<LlmMessage>) {
  return messages
    .flatMap((item) => {
      if (item.role !== "assistant") return []
      if (!completedTrackedModel(item)) return []
      return [`${item.id}:${item.time.completed}`]
    })
    .join("|")
}

export function usageRecords(messages: ReadonlyArray<LlmMessage>): UsageRecord[] {
  return messages.flatMap((item) => {
    if (item.role !== "assistant" || !item.tokens) return []
    return [
      {
        providerID: item.providerID.toLowerCase(),
        modelID: item.modelID.toLowerCase(),
        time: item.time,
        tokens: item.tokens,
      },
    ]
  })
}

export function childUsageRefreshKey(input: {
  sessionID: string
  session?: SessionInfo
  localChildSessionIDs: ReadonlyArray<string>
  messages: ReadonlyArray<LlmMessage>
}) {
  return [
    input.sessionID,
    input.session?.time.updated ?? "",
    input.localChildSessionIDs.join(","),
    input.messages
      .map((item) => `${item.id}:${item.role === "assistant" ? (item.time.completed ?? "") : ""}`)
      .join("|"),
  ].join("|")
}

export function mergeMessages(...groups: ReadonlyArray<ReadonlyArray<LlmMessage>>) {
  const result = new Map<string, LlmMessage>()
  for (const group of groups) {
    for (const message of group) {
      result.set(message.id, message)
    }
  }
  return [...result.values()]
}

export function isSubagentSession(session: SessionInfo) {
  if (session.parentID) return true
  return session.title?.includes(" subagent)") ?? false
}

function credentialsFor(snapshot: ProviderSnapshot, providerID: string) {
  const integrationID = providerIntegrationID(snapshot.providers, providerID)
  return snapshot.credentials
    .filter((item) => item.integrationID === integrationID || item.integrationID === providerID)
    .sort((left, right) => Number(right.active) - Number(left.active))
}

function hasProviderApiKey(
  snapshot: ProviderSnapshot,
  providerID: string,
  envNames: ReadonlyArray<string>,
) {
  if (credentialsFor(snapshot, providerID).some((item) => item.value.type === "key" && item.value.key.trim() !== "")) {
    return true
  }
  const provider = snapshot.providers.find((item) => item.id === providerID)
  const settings = isRecord(provider?.settings) ? provider.settings : undefined
  if (resolveSettingString(settings?.apiKey)) return true
  if (envNames.some((name) => (process.env[name] ?? "").trim() !== "")) return true
  if (configProviderApiKey(snapshot.config, providerID)) return true
  if (legacyProviderApiKey(snapshot.legacyAuth, providerID)) return true
  return false
}

function findProviderApiKey(snapshot: ProviderSnapshot, tracked: (typeof BALANCE_TRACKED_PROVIDERS)[number]) {
  let fromCredential: string | undefined
  for (const item of credentialsFor(snapshot, tracked.id)) {
    if (item.value.type === "key" && item.value.key.trim() !== "") {
      fromCredential = item.value.key.trim()
      break
    }
  }

  const provider = snapshot.providers.find((item) => item.id === tracked.id)
  const settings = isRecord(provider?.settings) ? provider.settings : undefined
  const candidates: Array<string | undefined> = [
    fromCredential,
    resolveSettingString(settings?.apiKey),
    ...tracked.env.map((name) => process.env[name]),
    configProviderApiKey(snapshot.config, tracked.id),
    legacyProviderApiKey(snapshot.legacyAuth, tracked.id),
  ]

  return candidates.find((item): item is string => typeof item === "string" && item.trim() !== "")?.trim()
}

function configProviderApiKey(config: ReadonlyArray<ConfigEntry> | undefined, providerID: string) {
  for (const entry of config ?? []) {
    const info: unknown = "info" in entry ? entry.info : undefined
    if (!isRecord(info)) continue
    const buckets: unknown[] = []
    if (isRecord(info.provider)) buckets.push(info.provider[providerID])
    if (isRecord(info.providers)) buckets.push(info.providers[providerID])
    for (const provider of buckets) {
      if (!isRecord(provider)) continue
      for (const bag of [provider.options, provider.settings]) {
        if (!isRecord(bag)) continue
        const key = resolveSettingString(bag.apiKey)
        if (key) return key
      }
    }
  }
  return undefined
}

function legacyProviderApiKey(auth: unknown, providerID: string) {
  if (!isRecord(auth)) return undefined
  const entry = auth[providerID]
  if (!isRecord(entry)) return undefined
  if (entry.type !== undefined && entry.type !== "api" && entry.type !== "key") return undefined
  return resolveSettingString(entry.key)
}

function resolveSettingString(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined
  const trimmed = value.trim()
  if (!trimmed) return undefined
  if (trimmed.startsWith("{env:") && trimmed.endsWith("}")) {
    const name = trimmed.slice(5, -1).trim()
    const fromEnv = name ? process.env[name] : undefined
    return typeof fromEnv === "string" && fromEnv.trim() !== "" ? fromEnv.trim() : undefined
  }
  return trimmed
}

function completedTrackedModel(message: LlmMessage) {
  if (message.role !== "assistant") return undefined
  if (message.time.completed === undefined) return undefined
  return trackedModel(message.providerID.toLowerCase(), message.modelID.toLowerCase())
}
