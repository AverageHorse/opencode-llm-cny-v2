import type { RGBA } from "@opentui/core"
import type { DisplayBalance } from "../balance.js"
import { BALANCE_TRACKED_PROVIDERS, TRACKED_PROVIDERS, type BalanceProviderID } from "../pricing.js"
import type { Theme } from "./theme.js"

export type BalanceState =
  | {
    status: "idle" | "loading" | "missing"
  }
  | {
    status: "ready"
    balance: DisplayBalance
    updatedAt: number
  }
  | {
    status: "error"
    message: string
  }

export type BalanceStateMap = Partial<Record<BalanceProviderID, BalanceState>>
export type TrackedProvider = (typeof TRACKED_PROVIDERS)[number]

// OpenTUI accepts CSS hex strings as colors. Keeping the low-balance color as
// a string avoids a runtime value import from @opentui/core, which is not part
// of the host module set available to local TUI plugins.
const orange = "#ff8700"

const LOW_BALANCE_CNY = 3
const HIGH_BALANCE_CNY = 9

export function balanceTone(theme: Theme, amount: number | undefined) {
  if (amount === undefined) return theme.success
  if (amount <= 0) return theme.error
  if (amount <= LOW_BALANCE_CNY) return orange
  if (amount <= HIGH_BALANCE_CNY) return theme.warning
  return theme.success
}

export function tokenSignature(tokens: Partial<Record<BalanceProviderID, string>>) {
  return BALANCE_TRACKED_PROVIDERS.map((provider) => `${provider.id}:${tokens[provider.id] ?? ""}`).join("|")
}
