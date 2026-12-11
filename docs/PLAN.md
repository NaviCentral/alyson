# Alyson: plan and progress

Alyson is a personal desktop trading station for stocks, ETFs and options. It runs on macOS and Windows 11, is used by one person, and is not distributed.

This file is the source of truth for what has been decided and how far the build has got. Development moves between machines and operating systems, so anything that matters has to be written here and pushed.

## Status

- **Current phase:** 0 (Foundation), not started.
- **Branch:** `phase-0-foundation`
- **Next step:** scaffold the Electron app and get the CI matrix green on macOS and Windows.

### Log

- 2026-12-11: Scoping finished. Plan written. No application code yet.
- 2026-12-11: Owner added `newsSources.txt` as the starting list of news outlets for phase 6.
- 2026-12-11: Added working rules for branches, parallel work, tests and code style; defined "trading session"; recorded that the repo is public during development.

## Decisions

### Scope

- Single user, personal use, no distribution.
- No long backtesting or model building. Suggestions come from rule-based screens plus Claude's reasoning over current data, shown with sources and logged with their outcomes.
- Trading style is a mix of intraday, swing, and options income or position trades.
- Full order execution, including multi-leg options and macros that trade. Every order stops at a manual confirmation.
- The GitHub repo is public during development so that CI on macOS and Windows is free, and goes private again before the app is used for live trading. The owner has accepted that the plan's details are visible while it is public. The whole project stays in git, identical locally and on GitHub; nothing is split out into untracked files except secrets and build output.

### Claude

- The app calls Claude through the Claude Agent SDK (TypeScript) using the local Claude subscription login, not API credits. Settings keep an API-key option as a fallback.
- Development sessions use Opus at xhigh effort.
- In the app, the research window and the briefings use Opus at high effort. The command bar uses a faster model to translate text into commands; this is a trial, and the model is chosen in phase 3.
- Claude is never in the path of a keystroke, a quote update, an alert or a macro replay.

### Stack

- Electron, TypeScript, React.
- TradingView Lightweight Charts.
- SQLite (one file) through `better-sqlite3`.
- Secrets in the OS keychain through Electron `safeStorage`. Secrets are never written to the repo or to exports.

### Core design

- **Command grammar.** Everything the app can do is a typed command. The command bar runs known commands directly and sends only free-form text to Claude, which returns commands. A macro is a saved command sequence and replays without a model call. "This symbol" resolves to the symbol in the focused panel.
- **Chart spec.** A chart is a small declarative spec: data (symbol, window), grouping (for example one series per trading day), derived lines (median, mean, VWAP, moving average, high/low band) and drawing style (candles or line). Keep the derived-line list short; readability comes before features.
- **Overlaid sessions.** "The last N days overlaid" draws each trading session on top of the others on one time-of-day axis. Each session gets its own colour and opacity from the theme, with the most recent the strongest; candles in an overlay are not coloured by up or down, so direction is shown by hollow versus filled bodies. Derived lines such as the median across sessions at each time are drawn on top in a contrasting colour.
- **Two ways to talk to it.** A one-line command bar that can be shown or hidden, and a separate research window for longer conversations whose results can be pinned to the layout or saved as macros.
- **Execution safety.** Claude fills in an order ticket and never sends an order. Fixed code checks the ticket against size and price limits, and the user confirms with a keypress. The agent that reads news has no order tools. Orders go to sandbox or paper accounts before live ones.
- **Alerts.** Desktop notifications only (no email or SMS), evaluated by fixed code against the live stream, with an in-app alert log.
- **Themes.** Every colour is a named token. Built-in themes: dark, light, colorblind (deuteranopia; blue and orange candles, hollow versus filled bodies) and high-contrast. Custom themes are stored in SQLite and travel with exports.
- **Concurrency.** The window never waits on work. Broker streams, database writes, feed fetching and Claude calls run outside the UI process, in Electron utility processes or worker threads. Independent requests run in parallel (several brokers, several feeds, several symbols). Briefings and research can fan out to Claude subagents, for example one per news category, with a cap on how many run at once because they draw on the subscription's limits.
- **Trading session.** One trading day's regular hours on the symbol's exchange: 9:30 a.m. to 4:00 p.m. Eastern for US stocks, ETFs and options. "The last five sessions" means the last five trading days, skipping weekends and market holidays. Pre-market and after-hours trading are left out unless asked for.
- **Backup.** Export and import of the SQLite file as a single snapshot, plus CSV export.

### Brokers

| Broker | Role | Notes |
|---|---|---|
| Tastytrade | First integration, full trading | Has a sandbox for testing orders |
| Charles Schwab | Second, full trading | Developer-app approval takes days; re-login every 7 days |
| Webull | Third | Official API needs an application; option-order coverage not yet confirmed |
| Robinhood | CSV import only | No official stock or options API known; not re-checked on 2026-12-11 |
| Alpaca | Paper account for testing orders | |

### Data

- Live quotes, intraday bars, option chains and greeks come from the broker streams.
- Massive (formerly Polygon), Stocks Basic plan: daily history and reference data, cached in SQLite. The plan's limits (end-of-day data, low rate limit, no options) are from memory and need checking.
- FRED for macro data.
- Unusual Whales API for options flow. Not yet purchased; a lifetime subscription gives 50% off the API plan. Buy it when phase 6 starts.
- News from feeds and APIs first (RSS, SEC EDGAR, Massive news). Scrape only where no feed exists.
- [newsSources.txt](../newsSources.txt) is the owner's starting list of news outlets, written as shorthand names. It is a guide, not a requirement to add them all at once. Several are paywalled (for example WSJ, NYT, WaPo, Bloomberg); use their feed headlines and summaries and do not work around paywalls.
- worldmonitor (`koala73/worldmonitor`) is used through its REST API or MCP server. Its code is AGPL-3.0 and is not bundled.

## Phases

Each phase ends with something that runs on both macOS and Windows 11.

### Phase 0: Foundation

- [ ] Node version pinned (`.nvmrc` and `engines`), npm as the package manager, lockfile committed
- [ ] Electron, TypeScript and React scaffold that opens an empty window on both operating systems
- [ ] `better-sqlite3` loads in the packaged app on both operating systems
- [ ] Installer builds: `.dmg` for macOS and `.exe` for Windows
- [ ] GitHub Actions matrix (macOS and Windows): typecheck, lint and tests on every push; installers built as artifacts on `main`
- [ ] ESLint, Prettier and `.editorconfig`
- [ ] `npm run dev`, `npm test` and `npm run dist` behave the same on both operating systems
- [ ] README documents how to set up a new workspace from a fresh clone
- [ ] Agent SDK smoke test: one prompt answered through the local subscription login on both operating systems

### Phase 1: Shell

- [ ] Dockable panel layout, saved and restored
- [ ] Theme tokens and the four built-in themes, plus follow-the-OS option; each theme includes an ordered series palette for overlays
- [ ] Command grammar, parser and registry
- [ ] Command bar (show or hide, history, completion)
- [ ] Chart spec and renderer on Massive daily data
- [ ] SQLite schema and migrations

### Phase 2: Tastytrade and live data

- [ ] Sandbox login, tokens in the keychain
- [ ] Streaming quotes and intraday bars
- [ ] Option chains and greeks
- [ ] Accounts and positions
- [ ] Session-overlay charts with derived lines (the "last 5 days overlaid with a median line" example)
- [ ] Alert engine for price and level rules, desktop notifications, alert log

### Phase 3: Natural language and macros

- [ ] Free-form text translated to commands by the faster model
- [ ] Macros: save, name, parameters, replay
- [ ] Research window on Opus at high effort, with pin-to-layout and save-as-macro

### Phase 4: Execution

- [ ] Order ticket, single and multi-leg
- [ ] Limit checks and keypress confirmation
- [ ] Tastytrade sandbox and Alpaca paper orders
- [ ] Fill and order alerts
- [ ] Audit log of every ticket and order
- [ ] Live orders

### Phase 5: More brokers

- [ ] Schwab behind the same broker interface
- [ ] Webull, after confirming option-order coverage
- [ ] Robinhood CSV import

### Phase 6: News and briefings

- [ ] Source registry built from `newsSources.txt`: canonical name, feed URL, category, and access (open or paywalled) for each outlet, added in batches starting with the markets and finance outlets
- [ ] Feed ingestion and storage, with de-duplication of stories that arrive through aggregators
- [ ] worldmonitor, FRED and Unusual Whales connections
- [ ] Scheduled morning and nightly briefings, with catch-up at launch
- [ ] News keyword alerts

### Phase 7: Suggestions and journal

- [ ] Rule-based screens (IV rank, unusual flow, earnings, key levels)
- [ ] Sourced suggestions
- [ ] Journal of suggestions and outcomes

### Phase 8: Packaging

- [ ] Installers polished, tray process, auto-start option
- [ ] Backup, restore and export

## Owner tasks

These can only be done by the account holder.

- [ ] Schwab: apply for a developer app
- [ ] Tastytrade: create a sandbox account
- [ ] Alpaca: open a paper account and generate keys
- [ ] Webull: submit the API application
- [ ] worldmonitor: get an API key or decide to self-host (before phase 6)
- [ ] Unusual Whales: buy the API plan (when phase 6 starts)

## Open questions

- Is the Windows 11 machine x64 or ARM64? This affects native modules and the Agent SDK's bundled binary.
- Installers are unsigned for now, which means a one-time warning at install. Revisit if that becomes a nuisance.