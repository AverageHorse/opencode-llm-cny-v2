/** @jsxImportSource @opentui/solid */
import type { ConfigEntry, CredentialEntry, SessionMessageInfo } from "@opencode/client"
import { Plugin } from "@opencode/plugin/tui"
import type { Context } from "@opencode/plugin/tui/context"
import { createEffect, createMemo, createSignal, For, onCleanup, onMount, Show } from "solid-js"
import { fetchDisplayBalance } from "./balance.js"
import { fetchCopilotUsage, type CopilotQuota } from "./copilot-usage.js"
import { fetchCodexUsage, type CodexUsage } from "./codex-usage.js"
import { fetchUsdCnyRate } from "./exchange-rate.js"
import { defaultStateDir, oauthCredentialFromEntries, readAuthJson, type StoredOAuthCredential } from "./oauth.js"
import { calculateTrackedSession, supportsBalance, type BalanceProviderID } from "./pricing.js"
import { ActivationPrompt, Divider, EmptyUsage, Header, ProviderBalance, Summary } from "./tui/components.js"
import { CodexUsagePanel } from "./tui/codex-components.js"
import { CopilotQuotaPanel } from "./tui/copilot-components.js"
import { errorMessage } from "./tui/format.js"
import { parseOptions, type Options } from "./tui/options.js"
import { randomCodexRefreshMs } from "./tui/refresh.js"
import {
  activeTrackedProviders,
  adaptMessages,
  childUsageRefreshKey,
  completedTrackedReplyKey,
  hasCopilotOAuthProvider,
  hasCopilotUsage,
  hasOpenAIApiKeyProvider,
  hasOpenAIOAuthProvider,
  hasOpenAIUsage,
  mergeMessages,
  providerIntegrationID,
  providerTokens,
  usageRecords,
  type LlmMessage,
  type ProviderSnapshot,
} from "./tui/session.js"
import { tokenSignature, type BalanceState, type BalanceStateMap } from "./tui/state.js"
import { themeFromContext } from "./tui/theme.js"

type CodexState =
  | { status: "idle" | "loading" }
  | { status: "ready"; usage: CodexUsage }
  | { status: "error"; message: string }
  | { status: "no-auth" }

type CopilotState =
  | { status: "idle" | "loading" }
  | { status: "ready"; quota: CopilotQuota }
  | { status: "error"; message: string }
  | { status: "no-auth" }

const MESSAGE_PAGE_LIMIT = 200
const MESSAGE_PAGE_COUNT = 25

async function fetchSessionMessages(client: Context["client"], sessionID: string): Promise<SessionMessageInfo[]> {
  const result: SessionMessageInfo[] = []
  let cursor: string | undefined
  for (let page = 0; page < MESSAGE_PAGE_COUNT; page++) {
    const response = await client.message.list({
      sessionID,
      limit: MESSAGE_PAGE_LIMIT,
      order: "asc",
      cursor,
    })
    const items = response.data ?? []
    result.push(...items)
    const next = response.cursor?.next ?? undefined
    if (!next || next === cursor || items.length === 0) break
    cursor = next
  }
  return result
}

function View(props: { context: Context; options: Options; sessionID: string }) {
  const context = props.context
  const theme = createMemo(() => themeFromContext(context.theme))
  const location = () => context.location ?? context.data.location.default()
  const stateDir = defaultStateDir()

  const [balances, setBalances] = createSignal<BalanceStateMap>({})
  const [credentials, setCredentials] = createSignal<ReadonlyArray<CredentialEntry>>([])
  const [configDocuments, setConfigDocuments] = createSignal<ReadonlyArray<ConfigEntry>>([])
  const [legacyAuth, setLegacyAuth] = createSignal<unknown>(undefined)
  const [remoteChildMessages, setRemoteChildMessages] = createSignal<ReadonlyArray<LlmMessage>>([])
  const [apiChildSessionIDs, setApiChildSessionIDs] = createSignal<ReadonlyArray<string>>([])
  const [codexSeedOverride, setCodexSeedOverride] = createSignal<StoredOAuthCredential | undefined>()

  const providers = createMemo(() => context.data.location.provider.list(location()) ?? [])
  const familyChildSessionIDs = createMemo(() =>
    context.data.session.family(props.sessionID).filter((id) => id !== props.sessionID).sort(),
  )
  const localChildSessionIDs = createMemo(() => {
    const ids = new Set<string>(familyChildSessionIDs())
    for (const id of apiChildSessionIDs()) ids.add(id)
    return [...ids].sort()
  })
  const session = createMemo(() => context.data.session.get(props.sessionID))
  const messages = createMemo(() => adaptMessages(context.data.session.message.list(props.sessionID)))
  const usageMessages = createMemo(() => mergeMessages(messages(), remoteChildMessages()))
  const providerSnapshot = createMemo<ProviderSnapshot>(() => ({
    providers: providers(),
    credentials: credentials(),
    config: configDocuments(),
    legacyAuth: legacyAuth(),
  }))
  const openAIApiKeyEnabled = createMemo(() => hasOpenAIApiKeyProvider(providerSnapshot()))
  const costMessages = createMemo(() =>
    openAIApiKeyEnabled()
      ? usageMessages()
      : usageMessages().filter((item) => item.role !== "assistant" || item.providerID.toLowerCase() !== "openai"),
  )
  const tokens = createMemo(() => providerTokens(providerSnapshot()))
  const activeProviders = createMemo(() => activeTrackedProviders(costMessages()))
  const activeBalanceProviders = createMemo(() => activeProviders().filter(supportsBalance))
  const hasTrackedUsage = createMemo(() => activeProviders().length > 0)
  const needsUsdCnyRate = createMemo(() =>
    activeProviders().some(
      (item) =>
        item.id === "openrouter" ||
        item.id === "xai" ||
        item.id === "anthropic" ||
        item.id === "openai" ||
        item.id === "google" ||
        item.id === "google-vertex",
    ),
  )
  const codexEnabled = createMemo(() => hasOpenAIOAuthProvider(providerSnapshot()) && hasOpenAIUsage(usageMessages()))
  const copilotEnabled = createMemo(
    () => hasCopilotOAuthProvider(providerSnapshot()) && hasCopilotUsage(usageMessages()),
  )
  const activated = createMemo(() => hasTrackedUsage() || codexEnabled() || copilotEnabled())
  const completedTrackedReplies = createMemo(() => completedTrackedReplyKey(costMessages()))
  const childRefreshKey = createMemo(() =>
    childUsageRefreshKey({
      sessionID: props.sessionID,
      session: session(),
      localChildSessionIDs: localChildSessionIDs(),
      messages: messages(),
    }),
  )
  const [usdCnyRate, setUsdCnyRate] = createSignal<number | undefined>()
  const summary = createMemo(() => calculateTrackedSession(usageRecords(costMessages()), { usdCnyRate: usdCnyRate() }))
  const visible = createMemo(() => props.options.showWhenEmpty || activated())
  const [codexState, setCodexState] = createSignal<CodexState>({ status: "idle" })
  const [copilotState, setCopilotState] = createSignal<CopilotState>({ status: "idle" })

  const controllers = new Map<BalanceProviderID, AbortController>()
  let previousTokenSignature = tokenSignature(tokens())
  let previousCompletedTrackedReplies = ""
  let childUsageRequest = 0
  let codexRefreshTimer: ReturnType<typeof setTimeout> | undefined
  let copilotRefreshTimer: ReturnType<typeof setTimeout> | undefined
  let credentialsReloadTimer: ReturnType<typeof setTimeout> | undefined
  let credentialsRequest = 0
  let exchangeRateController: AbortController | undefined
  let disposed = false

  const setProviderBalance = (providerID: BalanceProviderID, state: BalanceState) => {
    setBalances((current) => ({
      ...current,
      [providerID]: state,
    }))
  }

  const refreshProvider = (providerID: BalanceProviderID, current = tokens()[providerID]) => {
    controllers.get(providerID)?.abort()
    if (!current) {
      setProviderBalance(providerID, { status: "missing" })
      return
    }

    const next = new AbortController()
    controllers.set(providerID, next)
    setProviderBalance(providerID, { status: "loading" })
    fetchDisplayBalance(providerID, current, next.signal).then(
      (result) => {
        if (next.signal.aborted || controllers.get(providerID) !== next) return
        if (!result.ok) {
          setProviderBalance(providerID, { status: "error", message: result.message })
          return
        }
        setProviderBalance(providerID, { status: "ready", balance: result.balance, updatedAt: Date.now() })
      },
      (cause) => {
        if (next.signal.aborted || controllers.get(providerID) !== next) return
        setProviderBalance(providerID, { status: "error", message: errorMessage(cause) })
      },
    )
  }

  const refreshCredentials = async () => {
    const request = ++credentialsRequest
    const [entries, documents, auth] = await Promise.all([
      context.client.credential.list().catch(() => undefined),
      context.client.config.get().catch(() => undefined),
      readAuthJson(stateDir).catch(() => undefined),
    ])
    if (disposed || request !== credentialsRequest) return
    if (entries) setCredentials(entries)
    if (documents) setConfigDocuments(documents)
    setLegacyAuth(auth)
  }

  const refreshChildUsage = async () => {
    const request = ++childUsageRequest
    try {
      const children = await context.client.session.list({
        parentID: props.sessionID,
        order: "desc",
        limit: 100,
      })
      if (request !== childUsageRequest) return

      const fetched = new Set<string>()
      for (const child of children.data ?? []) {
        if (child.id !== props.sessionID) fetched.add(child.id)
      }
      setApiChildSessionIDs([...fetched].sort())

      const ids = new Set<string>(familyChildSessionIDs())
      for (const id of fetched) ids.add(id)
      if (ids.size === 0) {
        setRemoteChildMessages([])
        return
      }

      const responses = await Promise.all(
        [...ids].map(async (sessionID) => adaptMessages(await fetchSessionMessages(context.client, sessionID))),
      )
      if (request !== childUsageRequest) return
      setRemoteChildMessages(responses.flat())
    } catch {
      if (request !== childUsageRequest) return
      const fallback = localChildSessionIDs().flatMap((sessionID) =>
        adaptMessages(context.data.session.message.list(sessionID)),
      )
      setRemoteChildMessages(fallback)
    }
  }

  const refreshActive = () => {
    for (const provider of activeBalanceProviders()) {
      refreshProvider(provider.id)
    }
  }

  const refreshUsdCnyRate = () => {
    if (!needsUsdCnyRate()) return
    exchangeRateController?.abort()
    const next = new AbortController()
    exchangeRateController = next
    fetchUsdCnyRate(next.signal).then(
      (result) => {
        if (next.signal.aborted || exchangeRateController !== next) return
        if (result.ok) setUsdCnyRate(result.rate)
      },
      () => {
        // Keep the previous successful rate, or the pending warning if none was loaded yet.
      },
    )
  }

  let codexRequest = 0
  let copilotRequest = 0
  const clearCodexRefreshTimer = () => {
    clearTimeout(codexRefreshTimer)
    codexRefreshTimer = undefined
  }

  const scheduleCodexRefresh = () => {
    if (disposed || !codexEnabled()) return

    codexRefreshTimer = setTimeout(() => {
      void refreshCodexUsage()
    }, randomCodexRefreshMs())
  }

  const refreshCodexUsage = async () => {
    clearCodexRefreshTimer()
    if (disposed) return
    if (!codexEnabled()) {
      setCodexState({ status: "no-auth" })
      return
    }
    const request = ++codexRequest
    setCodexState((prev) => (prev.status === "ready" ? prev : { status: "loading" }))
    try {
      const integrationID = providerIntegrationID(providers(), "openai")
      const seed = codexSeedOverride() ?? oauthCredentialFromEntries(credentials(), integrationID)
      const result = await fetchCodexUsage(stateDir, {
        credential: seed,
        onRefresh: (credential) => {
          if (!disposed) setCodexSeedOverride(credential)
        },
      })
      if (disposed || request !== codexRequest) return
      if (result.ok) {
        setCodexState({ status: "ready", usage: result.usage })
      } else {
        setCodexState({ status: "error", message: result.message })
      }
    } catch (cause) {
      if (disposed || request !== codexRequest) return
      setCodexState({ status: "error", message: errorMessage(cause) })
    } finally {
      if (!disposed && request === codexRequest && codexEnabled()) {
        scheduleCodexRefresh()
      }
    }
  }

  const clearCopilotRefreshTimer = () => {
    clearTimeout(copilotRefreshTimer)
    copilotRefreshTimer = undefined
  }

  const scheduleCopilotRefresh = () => {
    if (disposed || !copilotEnabled()) return
    copilotRefreshTimer = setTimeout(() => {
      void refreshCopilotUsage()
    }, randomCodexRefreshMs())
  }

  const refreshCopilotUsage = async () => {
    clearCopilotRefreshTimer()
    if (disposed) return
    if (!copilotEnabled()) {
      setCopilotState({ status: "no-auth" })
      return
    }
    const request = ++copilotRequest
    setCopilotState((prev) => (prev.status === "ready" ? prev : { status: "loading" }))
    try {
      const integrationID = providerIntegrationID(providers(), "github-copilot")
      const seed = oauthCredentialFromEntries(credentials(), integrationID)
      const result = await fetchCopilotUsage(stateDir, { credential: seed })
      if (disposed || request !== copilotRequest) return
      if (result.ok) {
        setCopilotState({ status: "ready", quota: result.quota })
      } else {
        setCopilotState({ status: "error", message: result.message })
      }
    } catch (cause) {
      if (disposed || request !== copilotRequest) return
      setCopilotState({ status: "error", message: errorMessage(cause) })
    } finally {
      if (!disposed && request === copilotRequest && copilotEnabled()) {
        scheduleCopilotRefresh()
      }
    }
  }

  createEffect(() => {
    const current = tokenSignature(tokens())
    if (current === previousTokenSignature) return
    previousTokenSignature = current
    if (!activated()) return
    refreshActive()
  })

  createEffect(() => {
    childRefreshKey()
    void refreshChildUsage()
  })

  createEffect(() => {
    if (needsUsdCnyRate() && usdCnyRate() === undefined) refreshUsdCnyRate()
  })

  createEffect(() => {
    const current = completedTrackedReplies()
    if (current === previousCompletedTrackedReplies) return
    previousCompletedTrackedReplies = current
    if (current === "") return
    refreshActive()
  })

  createEffect(() => {
    if (!codexEnabled()) {
      clearCodexRefreshTimer()
      setCodexState({ status: "no-auth" })
      return
    }

    void refreshCodexUsage()
  })

  createEffect(() => {
    if (!copilotEnabled()) {
      clearCopilotRefreshTimer()
      setCopilotState({ status: "no-auth" })
      return
    }

    void refreshCopilotUsage()
  })

  onMount(() => {
    void refreshCredentials()
    void context.data.location.provider.sync(location()).catch(() => undefined)

    const reloadCredentials = () => {
      if (credentialsReloadTimer !== undefined) clearTimeout(credentialsReloadTimer)
      credentialsReloadTimer = setTimeout(() => {
        credentialsReloadTimer = undefined
        setCodexSeedOverride(undefined)
        void refreshCredentials()
      }, 200)
    }
    const stops = [
      context.data.on("credential.updated", reloadCredentials),
      context.data.on("credential.switched", reloadCredentials),
      context.data.on("config.updated", reloadCredentials),
      context.data.on("integration.updated", reloadCredentials),
      context.data.on("provider.updated", () => {
        void context.data.location.provider.sync(location()).catch(() => undefined)
        reloadCredentials()
      }),
    ]

    const interval = setInterval(() => {
      if (activated()) refreshActive()
      if (needsUsdCnyRate()) refreshUsdCnyRate()
    }, props.options.balanceRefreshMs)

    onCleanup(() => {
      clearInterval(interval)
      if (credentialsReloadTimer !== undefined) clearTimeout(credentialsReloadTimer)
      for (const stop of stops) stop()
    })
  })

  onCleanup(() => {
    disposed = true
    clearCodexRefreshTimer()
    clearCopilotRefreshTimer()
    if (credentialsReloadTimer !== undefined) clearTimeout(credentialsReloadTimer)
    for (const controller of controllers.values()) {
      controller.abort()
    }
    exchangeRateController?.abort()
  })

  return (
    <Show when={visible()}>
      <box
        border
        borderColor={theme().borderSubtle}
        backgroundColor={theme().backgroundElement}
        paddingTop={1}
        paddingBottom={1}
        paddingLeft={1}
        paddingRight={1}
        gap={1}
      >
        <Header
          theme={theme()}
          canRefresh={
            (hasTrackedUsage() && activeBalanceProviders().some((item) => tokens()[item.id] !== undefined)) ||
            codexEnabled() ||
            copilotEnabled() ||
            needsUsdCnyRate()
          }
          onRefresh={() => {
            refreshActive()
            refreshUsdCnyRate()
            void refreshCodexUsage()
            void refreshCopilotUsage()
          }}
        />
        <Show when={activated()} fallback={<ActivationPrompt theme={theme()} />}>
          <Show when={hasTrackedUsage()}>
            <Show when={summary().turns > 0} fallback={<EmptyUsage theme={theme()} />}>
              <Summary theme={theme()} summary={summary()} title={session()?.title} />
            </Show>
            <Divider theme={theme()} />
          </Show>
          <Show when={codexEnabled()}>
            <CodexUsagePanel theme={theme()} state={codexState()} />
            <Show when={hasTrackedUsage() || copilotEnabled()}>
              <Divider theme={theme()} />
            </Show>
          </Show>
          <Show when={copilotEnabled()}>
            <CopilotQuotaPanel theme={theme()} state={copilotState()} />
            <Show when={hasTrackedUsage()}>
              <Divider theme={theme()} />
            </Show>
          </Show>
          <For each={activeBalanceProviders()}>
            {(provider) => (
              <ProviderBalance
                theme={theme()}
                provider={provider}
                state={balances()[provider.id] ?? { status: "idle" }}
              />
            )}
          </For>
        </Show>
      </box>
    </Show>
  )
}

const plugin = Plugin.define({
  id: "llm-cny",
  setup(context) {
    const config = parseOptions(context.options)

    context.ui.slot({
      append: "sidebar.content",
      render: (slot) => <View context={context} options={config} sessionID={slot.sessionID} />,
    })
  },
})

export default plugin
