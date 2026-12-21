import type { RGBA } from "@opentui/core"
import type { Context } from "@opencode/plugin/tui/context"

/**
 * Palette used by the panel components. The V1 plugin consumed the terminal
 * theme's flat token names; V2 exposes semantic tokens, so we map them once to
 * keep the presentation code readable.
 */
export type Theme = {
  readonly text: RGBA
  readonly textMuted: RGBA
  readonly primary: RGBA
  readonly success: RGBA
  readonly warning: RGBA
  readonly error: RGBA
  readonly borderSubtle: RGBA
  readonly backgroundElement: RGBA
}

export function themeFromContext(tokens: Context["theme"]): Theme {
  return {
    text: tokens.text.base,
    textMuted: tokens.text.muted,
    primary: tokens.text.action.primary.base,
    success: tokens.text.feedback.success.base,
    warning: tokens.text.feedback.warning.base,
    error: tokens.text.feedback.error.base,
    borderSubtle: tokens.border.base,
    backgroundElement: tokens.background.raised.high,
  }
}
