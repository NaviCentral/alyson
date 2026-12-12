# Alyson: plan and progress

Alyson is a personal desktop trading station for stocks, ETFs and options. It runs on macOS and Windows 11, is used by one person, and is not distributed.

This file is the source of truth for what has been decided and how far the build has got. Development moves between machines and operating systems, so anything that matters has to be written here and pushed.

## Status

- **Current phase:** 3 (Natural language and macros), in progress. Phases 1 and 2 are complete and merged to `main`.
- **Branch:** `phase-3-language`
- **Next step:** streams L, M and R are merged into `phase-3-language`. The owner's checks on Kusanagi, with `npm run dev`:
  - Plain words in the command bar, such as "show me tesla's last five days overlaid with the median": Enter asks Claude, its commands appear in the bar, a second Enter runs them, and Esc brings the words back.
  - Run two commands, then `MACRO MORNING 2`; `MORNING AAPL` runs them for AAPL; the Library shows MORNING and can run, edit and delete it, and build a macro from history.
  - On a 5D overlaid chart, `TEMPLATE OPEN5`; `OPEN5 TSLA` shows TSLA that way; `BUILD` opens the chart builder, which previews, applies, saves and edits templates.
  - Research: ask about SPY and about your positions; the reply streams, shows which tools it used and cites its sources; ask for a macro, save it from the card and run it. No account number appears anywhere.

  Then tick the Phase 3 boxes the checks cover. Two Phase 2 checks are still open and do not block it; fix anything they find on this branch:
  - On Willow, the owner's Phase 2 checks: charts, `SPY C 5D OVER`, `SPY OC`, positions, an alert firing, and the session tags. Tastytrade credentials are per machine, so connect again in Settings → Brokers.
  - On a weekday, the watchlist and chart header show the latest trade from any session, tagged PRE, AH or OVN outside regular hours, with the change from the last regular close. The title bar names the session trading now. Start the app with `ALYSON_FEED_LOG` set (CLAUDE.md, Commands) to see the flags and times the stream sends.

### Log

- 2026-12-11: Scoping finished. Plan written. No application code yet.
- 2026-12-11: Owner added `newsSources.txt` as the starting list of news outlets for phase 6.
- 2026-12-11: Owner decisions: overlaid-session charts, Trade and Study modules with single or side-by-side views, reflow rules, 1920 x 1080 design baseline, Windows machine is x64.
- 2026-12-11: Owner decisions: five text size presets; window minimum settled at a 1920 x 1080 screen's usable area.
- 2026-12-11: Owner decisions: modules detachable to separate screens; full screen supported; visual style is modern with character, not minimalist.
- 2026-12-11: Added working rules for branches, parallel work, tests and code style; defined "trading session"; recorded that the repo is public during development.
- 2026-12-11: Phase 0 started on Opus. Scaffolded from the electron-vite React and TypeScript template. Switched SQLite to Node's built-in `node:sqlite`. Added a `--self-test` mode that checks SQLite, the bundled Claude Code runtime and the subscription login. All three pass on Willow (the Mac) in development and in the installed app. First CI run green on both systems: the installed Windows app passes the SQLite and Claude runtime checks.
- 2026-12-11: Kusanagi passed `npm run self-test` (all three checks, subscription login included) and `npm run dev`. Added `engine-strict` so npm refuses the wrong Node version, after Kusanagi's first install ran under an older Node. Phase 0 complete and merged to `main`.
- 2026-12-11: Phase 1 started. Owner approved the Bloomberg-like command style and asked for an always-visible settings button. Screens: Willow has one (MacBook Pro built-in display); Kusanagi has two, so detach and restore are tested there.
- 2026-12-11: Owner chose the Glass cockpit direction, with the command bar at the bottom. Command grammar and parser written and tested; layout model, chart spec, app state and actions defined.
- 2026-12-11: Shared foundations finished (state store and messaging, database layer, app skeleton, off-screen capture mode). Five streams built in parallel by agents in separate worktrees and merged: A windows and modules, B layout and reflow (own renderer, not dockview), C command bar, D Massive data, key storage, chart and watchlist, E four themes with validated chart colours. 96 tests. Nothing has yet run against Massive with a real key.
- 2026-12-11: CI green on both systems for the integrated Phase 1 (the installed app passes the SQLite and Claude runtime checks on each). Owner's first hands-on look on Willow was good. Work moves to Kusanagi for the two-screen and Windows checks.
- 2026-12-11: Owner's checks passed on Kusanagi (two 4K screens at 150%, 2560 x 1440 each in app units): caption buttons blend in with dark, light and a Windows contrast theme; the window drags by its title bar; Study detaches to the second screen and both windows return to their screens after a relaunch; closing Study docks it back and closing the main window quits; full screen from the button and F11; command bar keys; chart and watchlist filled from Massive with a real key. `npm run check` passes on Kusanagi. Phase 1 complete and merged to `main`.
- 2026-12-11: Phase 2 started on Kusanagi. Tastytrade's API checked: OAuth only since 2026-02-11, and the sandbox serves no usable market data. Owner decisions: market data, accounts and positions come from production through a read-only OAuth client; orders stay on the sandbox first. Our own small Tastytrade client instead of the official SDK.
- 2026-12-11: Phase 2 foundations: broker types and window API (`src/shared/broker.ts`), a broker utility process beside the services one (both on one request protocol), the Tastytrade OAuth and REST client with no automatic retry of refused credentials, merged market data subscriptions across windows, Settings → Brokers, the title bar's account chip, and key storage on Electron's async `safeStorage` calls (the deprecation warning is gone). 108 tests.
- 2026-12-11: Owner created the read-only OAuth client and connected on Kusanagi: the OAuth refresh and the account read work against Tastytrade's production API. Added a `--synthetic-feed` development mode and the alert hooks, then started streams Q, P, O, V and A.
- 2026-12-11: Streams Q, P, O, V and A merged into `phase-2-tastytrade` (315 tests). First run against Tastytrade's live stream on Kusanagi: quotes arrive over DXLink. After the close the stream moves to the next day, so its previous close becomes the latest session's own close; quotes now carry the sessions their prices belong to, and one rule shows the live trade in regular hours and otherwise the latest close against the close before it. A window joining a subscription that is already running now gets the latest values at once instead of waiting for the next change.
- 2026-12-11: Owner's checks on Kusanagi passed for charts, the session overlay, the option chain and positions. Alerts did not fire: a rule set while the price was already past its level waited for a crossing, and after the close no trade came to make one. A rule now fires as soon as the price is at or past its level, checked against the quote already held when the rule is set; checked end to end in the built app with the synthetic feed. Owner decision: alerts watch every session, after hours and overnight included, because US trading now runs 23/5.
- 2026-12-11: Owner decision: the watchlist and chart header show the latest trade from any session with a tag for its session. The stream now also subscribes to TradeETH, quotes carry the time of their last trade, and the change is measured from the last regular close before that trade. The title bar names the session trading now. Checked in a capture with synthetic after-hours trades; still to be seen on Tastytrade's stream on a weekday.
- 2026-12-11: Owner's alert check passed on Kusanagi: "SPY above 704" fired at once. The AH tag did not show. Added the trade's time to the hover text over a streamed price, and `ALYSON_FEED_LOG` to write the stream's raw trade and summary events to a file. The log showed that TradeETH sent nothing, and that Trade carried the after-hours trades with `extendedTradingHours` set but times inside regular hours (15:52:11 for SPY and six other stocks, 15:59:59 for three more). Quotes now keep that flag, a flagged trade timed in regular hours or between sessions counts as after hours, and its change is measured from that day's close. Tastytrade's own platform showed the same: SPY last 705.70, +0.41 (+0.06%) from Friday's close, with Monday's volume already started.
- 2026-12-11: Owner's check passed on Kusanagi: SPY shows 705.70 tagged AH, +0.06%. Owner decided to merge before the Willow checks, which stay open with the weekday session check. Phase 2 complete and merged to `main`.
- 2026-12-11: Phase 3 started on `phase-3-language`. Owner decisions: commands Claude returns from free-form text wait in the command bar for Enter; Haiku 5.5 is tried first for the command bar; the research conversation can read market data, positions and balances, and the web; macros run by name and are saved with `MACRO <name> <n>` or from the Library; lines across overlaid sessions leave out a session still trading. The overlay's median now does.
- 2026-12-12: Phase 3 streams merged into `phase-3-language` (422 tests; built and checked on Kusanagi). L: plain words the parser rejects go to Haiku 5.5 and come back as commands that wait in the bar for Enter; the phrase test (`npm run eval:commands`) scored 55 of 55 with a median of 1.7 s and p90 of 2.1 s, so Sonnet 5.5 was not needed. M: the Library panel (run, edit, delete, a macro from picked history) and the chart builder with a live preview. R: the research conversation on Opus 5.5 at high effort with read-only tools (quotes, daily and intraday bars, option chains and quotes, the portfolio with account numbers replaced by names, and macro or template proposals that save only from the panel) and web search; three real queries confirmed the tools, sources, resuming and streaming. Not yet run by the owner.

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
- In the app, the Study module's research conversation and the briefings use Opus at high effort. The command bar uses a faster model to translate text into commands: Haiku 5.5 first, measured against a set of phrases the owner would type, and Sonnet 5.5 if it misreads too many (owner, 2026-12-11).
- Commands Claude returns from free-form text are checked by the parser and shown in the command bar; they run when the user presses Enter (owner, 2026-12-11).
- The research conversation can read market data, the owner's positions and balances, and the web, with sources shown (owner, 2026-12-11). It has no order tools, and Claude Code's own file and shell tools are switched off.
- Research conversations are kept in the app's database. Claude Code's own transcript of each one, which a follow-up question resumes, is written under the user's Claude folder for the data directory and deleted with the conversation; it holds what the tools read, balances included. Transcripts stay on their machine, so a conversation continued elsewhere replays its stored text instead.
- Claude is never in the path of a keystroke, a quote update, an alert or a macro replay.

### Stack

- Electron 45 (bundles Node 24.23 and Chromium 156), TypeScript, React 19.
- Build tools: `electron-vite` 6 for development builds, `electron-builder` 26 for installers. npm, with the lockfile committed.
- Developer Node: 26 LTS, pinned in `.nvmrc` and installed through fnm on both machines.
- TradingView Lightweight Charts.
- SQLite (one file) through Node's built-in `node:sqlite`, run in a utility process because its API is synchronous. It is compiled into Electron 45 (SQLite 3.54.1), so there is no native module to build on either system. `better-sqlite3` is the fallback if `node:sqlite` ever falls short.
- Claude Agent SDK runs in the same utility process. Its bundled Claude Code binary is unpacked from the app archive at install time; the code passes its path to the SDK and strips `ANTHROPIC_API_KEY` and `ANTHROPIC_AUTH_TOKEN` from its environment so the subscription login is always used. That binary makes the installer about 256 MB.
- Secrets in the OS keychain through Electron `safeStorage`. Secrets are never written to the repo or to exports.
- Installers are unsigned. The Mac app carries an ad-hoc signature, so a downloaded build can be opened with "Open Anyway".

### Core design

- **Command grammar.** Bloomberg-like and short: symbol first, then a short function code (`AAPL C 6M` is a six-month chart of AAPL); app commands are just as short (`THEME DARK`, `TEXT +`, `VIEW SPLIT`). Full words work too (`AAPL chart 6 months`). Everything the app can do is a typed command. The command bar runs known commands directly and sends only free-form text to Claude, which returns commands. A macro is a saved command sequence and replays without a model call. "This symbol" resolves to the symbol in the focused panel. A macro runs by typing its name like any built-in command, with completion, and its parameters follow the name (`MORNING SPY`); a macro name cannot take a built-in command's code. Macros are saved with `MACRO <name> <n>` from the last n commands, or by picking commands from history in the Library (owner, 2026-12-11).
- **Chart spec.** A chart is a small declarative spec: data (symbol, window), grouping (for example one series per trading day), derived lines (median, mean, VWAP, moving average, high/low band) and drawing style (candles or line). Keep the derived-line list short; readability comes before features.
- **Overlaid sessions.** "The last N days overlaid" draws each trading session on top of the others on one time-of-day axis. Each session gets its own colour and opacity from the theme, with the most recent the strongest; candles in an overlay are not coloured by up or down, so direction is shown by hollow versus filled bodies. Derived lines such as the median across sessions at each time are drawn on top in a contrasting colour, and leave out a session still trading, so today's bars are compared with the finished sessions before them (owner, 2026-12-11).
- **Two modules.** The app has a Trade module and a Study module, chosen from inside the app by a switcher, a keyboard shortcut or a command. They can be shown one at a time or side by side with a draggable divider.
  - **Trade** is for quick reaction, for example at the market open: watchlists, live charts, chains, positions, order tickets and alerts. Nothing in it waits on Claude.
  - **Study** is for research and building ideas: the research conversation on Opus at high effort, the chart builder, screens, news and briefings, the journal, and the library of macros and templates.
  - Anything built in Study (a chart such as the five-day overlay, a screen, a command sequence) is saved as a macro or template and can then be run in Trade. A macro is a saved command sequence; a template is a saved chart spec or panel layout with the symbol left open.
  - The command bar is shared by both modules and can be shown or hidden.
  - A settings button is always visible in the window. Settings offers the common choices (theme, text size, view, accounts and keys) as ordinary controls, so nothing requires knowing a command.
  - Either module can be detached into its own window and placed on another screen, then docked back. Each window remembers its screen, position, size and whether it was full screen. If that screen is missing at launch, the module opens in the main window.
  - App state lives outside any one window, in the main process and its workers, and every window subscribes to it. A macro saved in a detached Study window is available in Trade at once. Each window has its own command bar and its own focused symbol.
- **Window and reflow.** Layouts are designed for 1920 x 1080 and larger; smaller sizes get no dedicated design. Rules:
  - Panels are sized as proportions of their module, so resizing the window or dragging the divider keeps the arrangement.
  - Each panel type has a smallest usable size. When a resize would push a panel below it, lower-priority panels fold into tabs; panels are never squeezed until unreadable and text never shrinks automatically.
  - Tables drop their lowest-priority columns before anything else gives way. Charts redraw to their container and thin out axis labels as they narrow.
  - Each module keeps one saved layout for full-window use and one for side-by-side use, because half the width needs a different arrangement.
  - Layouts are saved per display arrangement, so moving between machines or monitors restores the layout that fits.
  - The smallest window is what a 1920 x 1080 screen leaves after the operating system's menu bar or taskbar. Both development machines show at least that much.
  - Full screen is supported on both operating systems and is treated as one more window size: the same reflow rules apply and no separate layouts are kept. Because full screen hides the operating system's menu bar and title bar, every control the app needs (module switcher, view mode, detach, settings) is inside the window.
  - Panels are drawn by our own small renderer over the saved layout, not by dockview, which keeps its own layout tree as the source of truth and enforces pixel minimums instead of folding. Fitting never changes the saved layout: a split first takes room from roomier panels, then folds its least important child into the neighbouring least important tab group, so more room brings panels back.
- **Visual style.** Modern with some character; not minimalist, and not the flat grey utility look of CDE, XFCE or a Bloomberg terminal.
  - Flair goes into the frame around the data: layered surfaces with soft shadows and rounded corners, accent colour and gradients, a distinctive typeface for headings, drawn icons, and short transitions for docking, module switching and alerts.
  - Data areas stay clean. Charts, chains and tables put readability first, and numbers use a legible typeface with fixed-width digits.
  - Flair never costs responsiveness. Animate only transform and opacity, keep transitions under about 200 ms, put no blur or animation over regions that update with live data, and hold 60 frames per second while quotes stream. Honour the operating system's reduce-motion setting. The high-contrast theme drops decorative effects.
  - **Chosen direction: Glass cockpit** (owner, 2026-12-11), from the mock-ups in `design/mockups/` (direction 1). Deep navy layered surfaces, a blue-to-violet gradient accent, rounded panels with soft shadows, Space Grotesk headings, Inter for the interface and DM Mono for numbers. The other two directions stay in the mock-up file for reference.
  - The command bar sits at the bottom of the window, above the status bar (owner's choice).
- **Text size.** Five presets and no free-form value: smallest, small, normal, bigger, biggest. Starting values are 85%, 92%, 100%, 112% and 125%, to be tuned in phase 1. The preset scales text everywhere, including chart labels, along with the row heights and padding that depend on it; it does not scale chart geometry or line weights. Smallest usable panel sizes are measured in text units, so larger text folds panels into tabs sooner and nothing is clipped. The choice is set from settings or a command and is saved per display arrangement.
- **Execution safety.** Claude fills in an order ticket and never sends an order. Fixed code checks the ticket against size and price limits, and the user confirms with a keypress. The agent that reads news has no order tools. Orders go to sandbox or paper accounts before live ones.
- **Alerts.** Desktop notifications only (no email or SMS), evaluated by fixed code against the live stream, with an in-app alert log. Alerts watch every session: pre-market, regular hours, after hours and overnight, because US trading now runs 23 hours a day on weekdays (owner, 2026-12-11). A rule fires when the price is at or past its level, at once if it already is when the rule is set.
- **Themes.** Every colour is a named token. Built-in themes: dark, light, colorblind (deuteranopia; blue and orange candles, hollow versus filled bodies) and high-contrast. Custom themes are stored in SQLite and travel with exports.
- **Concurrency.** The window never waits on work. Broker streams, database writes, feed fetching and Claude calls run outside the UI process, in Electron utility processes or worker threads. Independent requests run in parallel (several brokers, several feeds, several symbols). Briefings and research can fan out to Claude subagents, for example one per news category, with a cap on how many run at once because they draw on the subscription's limits.
- **Trading session.** One trading day's regular hours on the symbol's exchange: 9:30 a.m. to 4:00 p.m. Eastern for US stocks, ETFs and options. "The last five sessions" means the last five trading days, skipping weekends and market holidays. Charts leave pre-market, after-hours and overnight trading out unless asked for. The watchlist and chart header show the latest trade from any session, tagged PRE, AH or OVN outside regular hours, with its change from the last regular-hours close before it (owner, 2026-12-11, because US trading now runs 23/5); alerts watch every session too (see Alerts). The sessions, Eastern: overnight 8 p.m. to 4 a.m. from Sunday night to Friday morning, pre-market 4:00 to 9:30, regular hours, after hours 4:00 to 8 p.m.
- **Backup.** Export and import of the SQLite file as a single snapshot, plus CSV export.

### Brokers

| Broker | Role | Notes |
|---|---|---|
| Tastytrade | First integration, full trading | Market data, accounts and positions from production through a read-only client; orders tested on the sandbox |
| Charles Schwab | Second, full trading | Developer-app approval takes days; re-login every 7 days |
| Webull | Third | Official API needs an application; option-order coverage not yet confirmed |
| Robinhood | CSV import only | No official stock or options API known; not re-checked on 2026-12-11 |
| Alpaca | Paper account for testing orders | |

Tastytrade, checked 2026-12-11 ([OAuth](https://developer.tastytrade.com/docs/authentication/oauth2.md), [sandbox](https://developer.tastytrade.com/docs/sandbox.md), [release notes](https://developer.tastytrade.com/docs/release-notes.md), [streaming](https://developer.tastytrade.com/docs/concepts/streaming.md), [rate limits](https://developer.tastytrade.com/docs/guides/rate-limits-and-backoff.md)):

- **Production and read-only by owner decision (2026-12-11).** Market data, accounts and positions come from the owner's production account through an OAuth client created with only the `read` scope, so that client cannot place orders. Orders go through a separate sandbox client first (phase 4). Every connection carries its environment, so the two cannot be confused.
- **OAuth only.** Password sessions (`POST /sessions`) were switched off on 2026-02-11. A personal OAuth client works only on its owner's account and needs no approval; granting `read` or `trade` needs 2FA on the account. The client secret is shown once; the refresh token does not expire and is not rotated. Both are stored in the keychain on each machine. Access tokens last 15 minutes and stay in memory, as do the 24-hour quote tokens.
- **Sandbox** (`api.cert.tastyworks.com`) has its own OAuth app; tokens do not work across environments. It serves no REST market data (HTTP 502) and documents no streaming bars or greeks. Trades and positions are wiped every 24 hours, and its account streamer has refused every connect since 2026-09-30.
- **Market data** streams over DXLink: `GET /api-quote-tokens` gives the websocket URL and token. Quotes, trades, summaries, greeks and candles; candles are subscribed with a start time and arrive up to now, then keep updating. Chains come from REST (`/option-chains/{symbol}/nested`) and carry no prices or greeks. DXLink needs a fully onboarded customer; REST quotes need a funded account.
- **Limits:** 5 streaming connections per login, 100 candle subscriptions and 25,000 subscriptions per connection. Repeated failed logins block the IP for about 8 hours, so a failed login is never retried automatically.
- **Our own client.** REST over `fetch` and DXLink over Node's `WebSocket`, not the official `@tastytrade/api` SDK: last updated May 2026, its README still shows the removed password login, and it has open bugs in candle subscriptions and disconnecting.
- Orders will need the `Accept-Version: 20261012` header; version 20250813 goes away on or after 2027-04-12.

### Data

- Live quotes, intraday bars, option chains and greeks come from the broker streams: Tastytrade production through the read-only client from phase 2.
- Massive (formerly Polygon), Stocks Basic plan: daily history and reference data, cached in SQLite. Checked 2026-12-11 ([plans](https://massive.com/stocks), [request limit](https://massive.com/knowledge-base/article/what-is-the-request-limit-for-massives-restful-apis), [publication time](https://massive.com/knowledge-base/article/on-the-free-basic-plan-when-can-i-pull-the-previous-trading-days-data)): free, 5 requests a minute (HTTP 429 beyond that), 2 years of history, end of day only, with a session's bars available from 8:15 p.m. ET (HTTP 403 before then); no snapshots, WebSockets, trades or quotes, and options are a separate product.
- Massive REST is `https://api.massive.com` with the key in an `Authorization: Bearer` header. Daily bars come from [`/v2/aggs/ticker/{symbol}/range/1/day/{from}/{to}`](https://massive.com/docs/rest/stocks/aggregates/custom-bars.md); [`/v2/aggs/grouped/locale/us/market/stocks/{date}`](https://massive.com/docs/rest/stocks/aggregates/daily-market-summary.md) returns one day for every stock in one request. Since 2026-12-07 a daily bar's `t` is 9:00 p.m. ET the evening before its date, when the overnight session opens.
- FRED for macro data.
- Unusual Whales API for options flow. Not yet purchased; a lifetime subscription gives 50% off the API plan. Buy it when phase 6 starts.
- News from feeds and APIs first (RSS, SEC EDGAR, Massive news). Scrape only where no feed exists.
- [newsSources.txt](../newsSources.txt) is the owner's starting list of news outlets, written as shorthand names. It is a guide, not a requirement to add them all at once. Several are paywalled (for example WSJ, NYT, WaPo, Bloomberg); use their feed headlines and summaries and do not work around paywalls.
- worldmonitor (`koala73/worldmonitor`) is used through its REST API or MCP server. Its code is AGPL-3.0 and is not bundled.

## Phases

Each phase ends with something that runs on both macOS and Windows 11.

### Phase 0: Foundation

- [x] Node version pinned (`.nvmrc` and `engines`), npm as the package manager, lockfile committed
- [x] Electron, TypeScript and React scaffold that opens a window on both operating systems
- [x] SQLite works in the packaged app on both operating systems
- [x] Installer builds: `.dmg` for macOS on Apple silicon (arm64) and `.exe` for Windows on x64
- [x] GitHub Actions matrix (macOS and Windows): typecheck, lint, format check and tests, then build the installers, self-test the installed app and keep the installers as run artifacts, on every push
- [x] ESLint, Prettier and `.editorconfig`
- [x] `npm run dev`, `npm run check`, `npm run dist` and `npm run self-test` behave the same on both operating systems
- [x] README documents how to set up a new workspace from a fresh clone
- [x] Agent SDK smoke test: one prompt answered through the local subscription login on both operating systems

### Phase 1: Shell

- [x] Three visual directions mocked up on the same Trade screen for the owner to choose from (Glass cockpit chosen, command bar at the bottom)
- [x] Trade and Study module frames with the switcher and three views: Trade only, Study only, side by side
- [x] Detach a module into its own window and dock it back; windows restore to their screens; full screen on both operating systems
- [x] App state held outside the windows, with each window subscribing to it
- [x] Dockable panel layout inside each module, saved per module, per view and per display arrangement (moving panels between modules and closing panels are not built yet)
- [x] Text size presets (five steps) wired through the theme tokens, chart labels and panel minimum sizes
- [x] Reflow rules: proportional sizing, smallest usable panel sizes, fold-into-tabs, column priority in tables
- [x] Theme tokens and the four built-in themes, plus follow-the-OS option; each theme includes an ordered series palette for overlays
- [x] Command grammar, parser and registry
- [x] Command bar (show or hide, history, completion)
- [x] Chart spec and renderer on Massive daily data
- [x] SQLite schema and migrations

Gaps found in Phase 1 that do not block the merge:

- Panels cannot be moved between modules or closed.
- "Open settings" buttons open the dialog at its first section. The chart and watchlist buttons should open the Data section.
- Market holidays and early closes are missing from the title-bar market clock and from the fetch schedule. On a holiday, each symbol spends one request that returns nothing.
- The watchlist fetches one symbol per request. Massive's grouped daily endpoint returns every stock for a day in one request.
- A window loads command history once, when it opens. Commands run in another window appear only after it reopens.
- Capture mode cannot replay mouse input, so dragging is checked by hand.

### Phase 2: Tastytrade and live data

- [x] Tastytrade login through the read-only production client, with the client secret and refresh token in the keychain
- [x] Streaming quotes and intraday bars
- [x] Option chains and greeks
- [x] Accounts and positions
- [x] Session-overlay charts with derived lines (the "last 5 days overlaid with a median line" example)
- [x] Alert engine for price and level rules, desktop notifications, alert log

### Phase 3: Natural language and macros

- [ ] Free-form text translated to commands by the faster model
- [ ] Macros: save, name, parameters, replay
- [ ] Study module: research conversation on Opus at high effort, with results saved as macros or templates
- [ ] Study module: chart builder and the macro and template library
- [ ] Macros and templates built in Study run in Trade

Phase 3 streams. The shared pieces are on `phase-3-language`; each stream works only in its own files and changes a shared interface only by agreement:

- **Shared (built):** Library types and checks (`src/shared/library.ts`); Library names, `;` between commands, and `MACRO`, `TEMPLATE`, `LIB`, `BUILD` and `RESEARCH` in the grammar (`src/shared/commands.ts`); running typed input (`src/shared/run.ts`); the `library_items` and research tables; the Library store, keeper and window API; the services process asking the main process for broker data (`ask` in `src/workers/serve.ts`, `answer` in `src/main/worker.ts`); stubs and types for translation (`src/shared/translate.ts`) and research (`src/shared/research.ts`); `agentBase` for every Agent SDK query.
- **L, plain language:** the translator (`src/workers/translator.ts`), sending text the parser rejects to it from the command bar and putting the answer in the bar, and the phrase test against Haiku 5.5.
- **M, macros and templates:** the Library panel (run, edit, rename, delete, new macro from history) and the chart builder panel.
- **R, research:** the research conversation (`src/workers/research.ts`), its read-only tools, the main process's answers for quotes and the portfolio, and the Research panel.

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
- [x] Tastytrade: turn on 2FA, create a production OAuth client with only the `read` scope, and create a grant for it. The client secret and refresh token are pasted into Alyson's settings on each machine, never into chat or the repo. Needed for phase 2.
- [ ] Tastytrade: create a sandbox account and its own OAuth client (before phase 4)
- [ ] Alpaca: open a paper account and generate keys
- [ ] Webull: submit the API application
- [ ] worldmonitor: get an API key or decide to self-host (before phase 6)
- [ ] Unusual Whales: buy the API plan (when phase 6 starts)

## Open questions

- ESLint 9 is deprecated, but ESLint 10 has to wait until `eslint-plugin-react` supports it (7.37.5 does not).
- `npm audit` reports 12 findings (11 moderate, 1 high, `tar`), all in `electron-builder`'s own dependencies, which run only while building installers. None ship in the app (`npm audit --omit=dev` is clean). The `tar` fix needs `tar` 8, which `electron-builder` 26 does not accept. Recheck when `electron-builder` 27 is stable.
- Installers are unsigned for now, which means a one-time warning at install. Revisit if that becomes a nuisance.
- dxFeed's specification puts regular-hours trades in Trade and extended-hours ones in TradeETH, but on Tastytrade after midnight on 2026-12-12 TradeETH sent nothing and Trade carried the after-hours trades, flagged by `extendedTradingHours` and timed inside regular hours. Check on a weekday, with `ALYSON_FEED_LOG` set, whether pre-market, after-hours and overnight trades arrive with times in their own sessions, whether TradeETH ever sends anything, and whether regular-hours trades are flagged false.
- Repeating alerts have no cooldown, so a choppy price can fire one several times a minute.
- A repeating alert still past its level fires again each time the app starts, because the engine's state is not saved.
- Overlays use absolute prices and only 5D can be overlaid. A percent-change mode and longer "typical day" overlays (10 or 20 sessions) are possible.
- Positions and balances are read every 30 seconds while shown; Tastytrade publishes no request limits.
- Text the parser reads as a command never reaches Claude: "tesla" focuses a symbol TESLA and "apple chart" charts APPLE, since both look like tickers. A list of real symbols would catch these.
- A mistyped command of two words or more ("AAPL C 7M") goes to Claude, which usually suggests the fix, rather than only showing the parser's complaint (shown on hover). Each one spends a call.
- A request only partly possible ("chart tesla and buy 100") is refused whole rather than half done.
- Library runs are not added to the command history. Renaming a template in the Library while it is open in the builder leaves the builder with the old name. The builder disables overlay outside 5D, while the chart header's overlay button moves to 5D instead.
- Research opens only https links; plain http sources show as text. A reply's text sometimes arrives in one burst rather than streaming. Limits to confirm with use: two replies at once, 30 tool turns a reply, research subscriptions dropped after 5 idle minutes. Layout templates cannot be proposed.
- Symbols with a class suffix are written `BRK.B` in the app and `BRK/B` by Tastytrade; nothing converts between them yet.
- Open interest is not shown in the chain, because the shared Quote type has no field for it.
- More than 100 candle series on one stream connection are left empty, with only a log line saying why.
- Massive's daily bars have started at the overnight session's open since 2026-12-07. Check with a real key whether their open and volume now include overnight trading; if so they no longer match the regular-hours trading session defined above.