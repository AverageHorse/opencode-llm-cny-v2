import type { WindowLimit } from "../codex-usage.js"

export function formatWindowLabel(limit: WindowLimit): string {
  const seconds = limit.windowSeconds
  if (seconds >= 2592000 && seconds % 2592000 === 0) return `${seconds / 2592000}mo (30d) limit`
  if (seconds >= 86400 && seconds % 86400 === 0) return `${seconds / 86400}d (24h) limit`
  if (seconds >= 3600 && seconds % 3600 === 0) return `${seconds / 3600}h limit`
  if (seconds >= 60) return `${Math.round(seconds / 60)}min limit`
  return "Usage limit"
}
