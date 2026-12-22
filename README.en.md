# opencode-llm-cny-v2

Unofficial port of the [`llm-cny`](https://www.npmjs.com/package/llm-cny) plugin for the **OpenCode V2** terminal TUI. The original V1 version: [ahasasjeb/opencode-tui-deepseek-cny](https://github.com/ahasasjeb/opencode-tui-deepseek-cny) (MIT).

Russian original: [README.md](README.md).

The panel in the TUI right sidebar shows the current session cost in yuan, provider balances, and subscription limits.

## What it shows

- current session cost in CNY by tokens (including cache and reasoning) for models from the price table;
- DeepSeek and moonshot China balances (the API key is taken from OpenCode V2 credential storage, provider settings, environment variables, or legacy `auth.json`);
- Codex limits (OpenAI OAuth) and GitHub Copilot quotas (OAuth);
- automatic refresh of balances and limits after model responses and on a timer; the "Refresh" button in the header refreshes the data manually.

## Installation

Clone the repository into the OpenCode plugins directory:

```bash
git clone opencode-llm-cny-v2 ~/.config/opencode/plugins/llm-cny
```

The plugin is discovered automatically when the terminal TUI starts (`opencode`). Requires OpenCode V2 (tested on CLI 2.6.6 and `@opencode/plugin` types 2.5.1 / 2.6.6). No service restart is needed.

Options can be passed in `~/.config/opencode/cli.json` (the path is relative to the `~/.config/opencode` directory, or an absolute path can be used):

```jsonc
{
  "plugins": [
    {
      "package": "./plugins/llm-cny",
      "options": {
        "balanceRefreshMs": 600000,
        "showWhenEmpty": true
      }
    }
  ]
}
```

- `balanceRefreshMs` — interval for refreshing balances and limits, default `600000` ms, minimum `60000`.
- `showWhenEmpty` — show the panel with an activation hint even if the session has not had any supported models yet (default `true`).

## Differences from upstream

- The plugin is written for the TUI Plugin API V2: `Plugin.define({ id: "llm-cny", setup(context) })`, slot `sidebar.content`, entry point `./tui` in `package.json`.
- Data is read from V2: `context.data.session.*`, `context.data.location.provider`, `context.client.credential`, `context.client.config`, `context.client.message.list`, `context.client.session.list`.
- Added a V2 message adapter (`assistant` / `user` / `model-switched`) and child session accounting via the V2 API.
- V2 theme colors are mapped to the component palette (`src/tui/theme.ts`).
- The panel UI is in English (upstream texts are in Chinese) so it does not depend on CJK fonts being available in the terminal.
- Removed the npm update check (it suggested a command for the V1 package version).
- Removed the runtime import of `@opentui/core` (it is unavailable to local TUI plugins); the low-balance color is specified as a hex string.
- Updated DeepSeek prices per the [official page](https://api-docs.deepseek.com/zh-cn/quick_start/pricing/) (December 2026):
  - `deepseek-flash` and the legacy alias `deepseek-v4-flash`: off-peak 0.02 / 1 / 4 CNY, peak 0.04 / 2 / 8 CNY (cache hit / cache miss / output per million tokens);
  - `deepseek-v4-pro`: off-peak 0.15 / 4.5 / 13.5 CNY, peak 0.30 / 9 / 27 CNY;
  - peak hours: Beijing time (UTC+8), Mon–Fri 09:00–12:00 and 14:00–18:00; other times and weekends are off-peak. Chinese public holiday weekdays are not taken into account and are billed at the peak rate.

## Development

```bash
bun install
bun test
bun run typecheck
```

Structure:

- `src/tui.tsx` — TUI plugin entry point and the main panel component.
- `src/tui/` — state, session adapter, components, theme, formatting.
- `src/pricing.ts`, `src/pricing/` — models, prices, and cost calculation.
- `src/balance.ts`, `src/codex-usage.ts`, `src/copilot-usage.ts`, `src/oauth.ts`, `src/exchange-rate.ts` — balance, limits, and exchange rate requests.
- `test/` — tests on `bun:test`.

## Limitations

- Works only in the terminal TUI (CLI), not in OpenCode Desktop/Rune.
- Price tables for other providers (Kimi, GLM, Qwen, MiniMax, Claude, GPT, Gemini, etc.) are taken from upstream unchanged and may be outdated.
- Refreshing Codex OAuth tokens obtained from V2 storage is kept in the memory of the current TUI session; it is not written to credential storage.
- The plugin does not replace official billing: actual costs and limits may differ.

## License

MIT. Based on [ahasasjeb/opencode-tui-deepseek-cny](https://github.com/ahasasjeb/opencode-tui-deepseek-cny); the license text is preserved in `LICENSE`.
