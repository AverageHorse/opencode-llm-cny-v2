/** @jsxImportSource @opentui/solid */
import type { RGBA } from "@opentui/core"
import { createSignal, For, Match, Show, Switch } from "solid-js"
import type { BalanceTrackedProvider, SessionCostSummary } from "../pricing.js"
import { formatDetails, formatMoney, formatTime, formatTokens } from "./format.js"
import { balanceTone, type BalanceState } from "./state.js"
import type { Theme } from "./theme.js"

export function Header(props: { theme: Theme; canRefresh: boolean; onRefresh: () => void }) {
  const [hovered, setHovered] = createSignal(false)
  const refreshHovered = () => props.canRefresh && hovered()

  return (
    <box flexDirection="row" justifyContent="space-between">
      <text fg={props.theme.text}>
        <span style={{ fg: props.theme.primary }}>◆</span> <b>LLM CNY</b>
      </text>
      <Show when={props.canRefresh}>
        <text
          fg={refreshHovered() ? props.theme.primary : props.theme.textMuted}
          bg={refreshHovered() ? props.theme.borderSubtle : undefined}
          selectable={false}
          onMouseOver={() => setHovered(true)}
          onMouseOut={() => setHovered(false)}
          onMouseDown={props.onRefresh}
        >
          {" Refresh "}
        </text>
      </Show>
    </box>
  )
}

export function Summary(props: { theme: Theme; summary: SessionCostSummary; title?: string }) {
  const anthropicModels = () => props.summary.models.filter((item) => item.providerID === "anthropic")
  const cacheWrite1hTotal = () => props.summary.cacheWrite1hCostCny
  const hasAnthropicCacheWrite = () => anthropicModels().some((item) => item.cacheWrite1hCostCny > 0)

  return (
    <box gap={1}>
      <MetricRow theme={props.theme} label="Cost" value={formatMoney(props.summary.costCny)} strong />
      <MetricRow theme={props.theme} label="Requests" value={`${props.summary.turns} req.`} />
      <text fg={props.theme.textMuted}>
        Input {formatTokens(props.summary.cacheMissInputTokens)} · Cache {formatTokens(props.summary.cacheHitInputTokens)}
      </text>
      <text fg={props.theme.textMuted}>
        Output {formatTokens(props.summary.outputTokens)} · Reasoning {formatTokens(props.summary.reasoningTokens)}
      </text>
      <Show when={hasAnthropicCacheWrite()}>
        <text fg={props.theme.textMuted}>
          Claude 1h cache write: +{formatMoney(cacheWrite1hTotal())} (not included in total)
        </text>
      </Show>
      <For each={props.summary.models}>
        {(item) => (
          <box>
            <MetricRow
              theme={props.theme}
              label={`${item.providerLabel} ${item.modelLabel}`}
              value={`${item.turns} req. · ${formatMoney(item.costCny)}`}
            />
            <For each={item.warnings}>
              {(warning) => (
                <text fg={props.theme.warning} wrapMode="word">
                  {warning}
                </text>
              )}
            </For>
          </box>
        )}
      </For>
    </box>
  )
}

export function ActivationPrompt(props: { theme: Theme }) {
  return (
    <box gap={1}>
      <text fg={props.theme.textMuted} wrapMode="word">
        Activates after a reply from DeepSeek, moonshot China, Xiaomi MiMo, ZhipuAI, Alibaba Cloud, xAI, Anthropic,
        OpenAI API Key or GitHub Copilot OAuth.
      </text>
    </box>
  )
}

export function EmptyUsage(props: { theme: Theme }) {
  return (
    <box gap={1}>
      <MetricRow theme={props.theme} label="Cost" value="¥0.0000" strong />
      <text fg={props.theme.textMuted}>No supported model usage in this session yet</text>
    </box>
  )
}

export function ProviderBalance(props: {
  theme: Theme
  provider: BalanceTrackedProvider
  state: BalanceState
}) {
  const amount = () => (props.state.status === "ready" ? props.state.balance.amount : undefined)
  const tone = () => balanceTone(props.theme, amount())

  return (
    <box gap={1}>
      <text fg={props.theme.textMuted}>Balance · {props.provider.label}</text>
      <Switch>
        <Match when={props.state.status === "idle" || props.state.status === "loading"}>
          <text fg={props.theme.textMuted}>Loading balance...</text>
        </Match>
        <Match when={props.state.status === "missing"}>
          <text fg={props.theme.warning} wrapMode="word">
            API Key not found: {props.provider.label}
          </text>
        </Match>
        <Match when={props.state.status === "error"}>
          <text fg={props.theme.error} wrapMode="word">
            {(props.state.status === "error" && props.state.message) || "Failed to load balance"}
          </text>
        </Match>
        <Match when={props.state.status === "ready"}>
          <box gap={1}>
            <MetricRow
              theme={props.theme}
              label={props.state.status === "ready" && props.state.balance.isAvailable ? "Available" : "Unavailable"}
              value={`${props.state.status === "ready" ? props.state.balance.currency : "CNY"} ${props.state.status === "ready" ? props.state.balance.totalBalance : "0"
                }`}
              color={tone()}
              strong
            />
            <Show when={props.state.status === "ready" && props.state.balance.details.length > 0}>
              <text fg={props.theme.textMuted}>
                {props.state.status === "ready" ? formatDetails(props.state.balance.details) : ""}
              </text>
            </Show>
            <Show when={amount() !== undefined && amount()! <= 3}>
              <text fg={tone()} wrapMode="word">
                Low balance - top up in the {props.provider.label} console
              </text>
            </Show>
            <text fg={props.theme.textMuted}>Balance may lag up to 5 min - use Refresh to update</text>
            <text fg={props.theme.textMuted}>
              {props.state.status === "ready" ? formatTime(props.state.updatedAt) : ""}
            </text>
          </box>
        </Match>
      </Switch>
    </box>
  )
}

export function MetricRow(props: {
  theme: Theme
  label: string
  value: string
  strong?: boolean
  color?: RGBA | string
}) {
  return (
    <box flexDirection="row" justifyContent="space-between" gap={1}>
      <text fg={props.theme.textMuted}>{props.label}</text>
      <text fg={props.color ?? (props.strong ? props.theme.success : props.theme.text)}>
        <Show when={props.strong} fallback={props.value}>
          <b>{props.value}</b>
        </Show>
      </text>
    </box>
  )
}

export function Divider(props: { theme: Theme }) {
  return <text fg={props.theme.borderSubtle}>────────────────────────</text>
}
