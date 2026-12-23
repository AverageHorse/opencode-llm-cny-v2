# opencode-llm-cny-v2

**Русский** | [English](README.en.md)

## Short English summary

Unofficial OpenCode V2 TUI port of [`llm-cny`](https://www.npmjs.com/package/llm-cny) (upstream: [ahasasjeb/opencode-tui-deepseek-cny](https://github.com/ahasasjeb/opencode-tui-deepseek-cny), MIT). It adds a sidebar panel with per-session CNY cost estimates, DeepSeek and moonshot China balances, Codex limits and GitHub Copilot quotas. Clone it into `~/.config/opencode/plugins/llm-cny` to load it in the terminal TUI.

## Описание

Неофициальный порт плагина [`llm-cny`](https://www.npmjs.com/package/llm-cny) для терминального TUI **OpenCode V2**. Исходная версия для V1: [ahasasjeb/opencode-tui-deepseek-cny](https://github.com/ahasasjeb/opencode-tui-deepseek-cny) (MIT).

Панель в правом сайдбаре TUI показывает стоимость текущей сессии в юанях, баланс провайдеров и лимиты подписок.

## Что показывает

- стоимость текущей сессии в CNY по токенам (с учётом кэша и reasoning) для моделей из таблицы цен;
- баланс DeepSeek и moonshot China (API Key берётся из хранилища кредитов OpenCode V2, настроек провайдера, переменных окружения или legacy `auth.json`);
- лимиты Codex (OpenAI OAuth) и квоты GitHub Copilot (OAuth);
- автоматическое обновление баланса и лимитов после ответов модели и по таймеру; кнопка «Refresh» в заголовке обновляет данные вручную.

## Установка

Склонируйте репозиторий в каталог плагинов OpenCode:

```bash
git clone opencode-llm-cny-v2 ~/.config/opencode/plugins/llm-cny
```

Плагин обнаруживается автоматически при запуске терминального TUI (`opencode`). Требуется OpenCode V2 (проверено на CLI 2.6.6 и типах `@opencode/plugin` 2.5.1 / 2.6.6). Перезапуск сервиса не нужен.

Опции можно передать в `~/.config/opencode/cli.json` (путь указывается относительно каталога `~/.config/opencode`, либо можно указать абсолютный путь):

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

- `balanceRefreshMs` — интервал обновления баланса и лимитов, по умолчанию `600000` мс, минимум `60000`.
- `showWhenEmpty` — показывать панель с подсказкой активации, даже если в сессии ещё не было поддерживаемых моделей (по умолчанию `true`).

## Отличия от upstream

- Плагин написан под TUI Plugin API V2: `Plugin.define({ id: "llm-cny", setup(context) })`, слот `sidebar.content`, точка входа `./tui` в `package.json`.
- Данные читаются из V2: `context.data.session.*`, `context.data.location.provider`, `context.client.credential`, `context.client.config`, `context.client.message.list`, `context.client.session.list`.
- Добавлен адаптер сообщений V2 (`assistant` / `user` / `model-switched`) и учёт дочерних сессий через V2 API.
- Цвета темы V2 маппятся на палитру компонентов (`src/tui/theme.ts`).
- Интерфейс панели на английском (в upstream тексты на китайском), чтобы не зависеть от наличия CJK-шрифтов в терминале.
- Убрана проверка обновлений npm (она предлагала команду для пакетной V1-версии).
- Убран runtime-импорт `@opentui/core` (локальным TUI-плагинам он недоступен); цвет низкого баланса задан hex-строкой.
- Обновлены цены DeepSeek по [официальной странице](https://api-docs.deepseek.com/zh-cn/quick_start/pricing/) (декабрь 2026):
  - `deepseek-flash` и старый алиас `deepseek-v4-flash`: непик 0.02 / 1 / 4 CNY, пик 0.04 / 2 / 8 CNY (попадание в кэш / промах кэша / вывод за миллион токенов);
  - `deepseek-v4-pro`: непик 0.15 / 4.5 / 13.5 CNY, пик 0.30 / 9 / 27 CNY;
  - пиковые часы: Пекин (UTC+8), пн–пт 09:00–12:00 и 14:00–18:00; остальное время и выходные — непиковые. Китайские праздничные будни не учитываются и считаются по пиковому тарифу.

## Разработка

```bash
bun install
bun test
bun run typecheck
```

Структура:

- `src/tui.tsx` — точка входа TUI-плагина и основной компонент панели.
- `src/tui/` — состояние, адаптер сессий, компоненты, тема, форматирование.
- `src/pricing.ts`, `src/pricing/` — модели, цены и расчёт стоимости.
- `src/balance.ts`, `src/codex-usage.ts`, `src/copilot-usage.ts`, `src/oauth.ts`, `src/exchange-rate.ts` — запросы баланса, лимитов и курса валют.
- `test/` — тесты на `bun:test`.

## Ограничения

- Работает только в терминальном TUI (CLI), не в OpenCode Desktop/Rune.
- Таблицы цен остальных провайдеров (Kimi, GLM, Qwen, MiniMax, Claude, GPT, Gemini и т.д.) взяты из upstream без изменений и могут быть неактуальны.
- Обновление OAuth-токенов Codex, полученных из хранилища V2, держится в памяти текущей сессии TUI; в хранилище кредитов не записывается.
- Плагин не заменяет официальный биллинг: фактическая стоимость и лимиты могут отличаться.

## Лицензия

MIT. Основано на проекте [ahasasjeb/opencode-tui-deepseek-cny](https://github.com/ahasasjeb/opencode-tui-deepseek-cny); текст лицензии сохранён в `LICENSE`.
