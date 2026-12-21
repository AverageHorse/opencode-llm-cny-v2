import type { Price, ModelPriceEntry } from "./types.js"

// Official DeepSeek CNY prices (per million tokens), updated 2026-12:
// https://api-docs.deepseek.com/zh-cn/quick_start/pricing/
// Peak hours are Beijing time Mon-Fri 09:00-12:00 and 14:00-18:00, excluding
// Chinese statutory holidays; all other hours and weekends are off-peak.
// Statutory holidays that fall on weekdays are not modeled and use peak rates.
const BEIJING_OFFSET_MS = 8 * 60 * 60 * 1000

export function isDeepseekPeakTime(time: number) {
  const date = new Date(time + BEIJING_OFFSET_MS)
  const day = date.getUTCDay()
  if (day === 0 || day === 6) return false
  const minutes = date.getUTCHours() * 60 + date.getUTCMinutes()
  return (minutes >= 9 * 60 && minutes < 12 * 60) || (minutes >= 14 * 60 && minutes < 18 * 60)
}

const flashIdlePrice: Price = {
  cacheHitInput: 0.02,
  cacheMissInput: 1,
  output: 4,
  discounted: false,
}

const flashPeakPrice: Price = {
  cacheHitInput: 0.04,
  cacheMissInput: 2,
  output: 8,
  discounted: false,
}

const proIdlePrice: Price = {
  cacheHitInput: 0.15,
  cacheMissInput: 4.5,
  output: 13.5,
  discounted: false,
}

const proPeakPrice: Price = {
  cacheHitInput: 0.3,
  cacheMissInput: 9,
  output: 27,
  discounted: false,
}

export function flashPriceFor(time: number): Price {
  return isDeepseekPeakTime(time) ? flashPeakPrice : flashIdlePrice
}

export function proPriceFor(time: number): Price {
  return isDeepseekPeakTime(time) ? proPeakPrice : proIdlePrice
}

// Kept for compatibility with callers that still read the off-peak constants.
export const flashPrice = flashIdlePrice
export const proPrice = proIdlePrice

export const DEEPSEEK_ENTRIES: readonly ModelPriceEntry[] = [
  {
    providerID: "deepseek",
    providerLabel: "DeepSeek",
    modelID: "deepseek-v4-flash",
    modelLabel: "V4.1 Flash",
    priceFor: (time) => flashPriceFor(time),
  },
  {
    providerID: "deepseek",
    providerLabel: "DeepSeek",
    modelID: "deepseek-v4-pro",
    modelLabel: "V4 Pro",
    priceFor: (time) => proPriceFor(time),
  },
  {
    providerID: "deepseek",
    providerLabel: "DeepSeek",
    modelID: "deepseek-flash",
    modelLabel: "V4.1 Flash",
    priceFor: (time) => flashPriceFor(time),
  },
]
