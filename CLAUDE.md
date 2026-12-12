# Alyson

A personal desktop trading station for stocks, ETFs and options, built with Electron, TypeScript and React for macOS and Windows 11.

## Start here

Read [docs/PLAN.md](docs/PLAN.md) before doing anything. Its Status section says which phase is in progress and what the next step is. Its Decisions section is settled; ask before going against it.

## Commands

- `npm run check` runs typecheck, lint, format check and tests, as CI does. Run it before committing.
- `npm run self-test` checks SQLite, the bundled Claude Code runtime and the subscription login. `npm run dist` then `npm run self-test:packaged` does the same against the installed app.
- If `node` is not found, load fnm first: `eval "$(fnm env --shell zsh)"` on macOS.
- To look at the UI without opening a window on the owner's screen, build, then capture a 1920 x 1080 screenshot. Always pass a throwaway `--data-dir` so the owner's own settings are not changed:
  `npm run build && npx electron . --data-dir=<temp dir> --capture=<file.png>`
  Add `--capture-actions='<JSON array of actions>'` to change state first (for example `[{"type":"setView","window":"main","view":"split"}]`), or `--capture-ui=settings` to open the settings dialog.
- Do not run `npm run dev` or open app windows while the owner may be using the machine, unless they ask.
- To see what Tastytrade's market data stream sends, set `ALYSON_FEED_LOG` to a file path before starting the app. The server's field confirmation and the raw Trade, TradeETH and Summary events are appended to it, one JSON object a line. It holds market data only, no tokens.

## Layout

- `src/main`: Electron main process. Windows, IPC, and starting the background processes.
- `src/workers`: utility processes for work that must not block any window (database, Claude, later broker streams and feeds).
- `src/preload`: the narrow API exposed to the renderer. The renderer is sandboxed and has no Node access.
- `src/renderer`: the React UI.
- `src/shared`: types and constants used by more than one of the above.

## Keeping progress in the repo

Development moves between machines and between macOS and Windows 11. Nothing outside the repo travels, including Claude's local memory, so:

The development machines are **Willow** (macOS, Apple silicon) and **Kusanagi** (Windows 11, x64). Name the machine in Log entries in `docs/PLAN.md` when it matters, for example when something was verified on only one of them.

A working session is one sitting of development on one machine, usually one Claude Code conversation. It is unrelated to a trading session, which `docs/PLAN.md` defines.

- When a task is finished, tick its checkbox in `docs/PLAN.md` in the same commit as the work.
- At the end of a working session, update the Status section, add a dated line to the Log, then commit and push, even if the phase is unfinished.
- Record new decisions and open questions in `docs/PLAN.md` when they are made.
- Keep the repo whole: every project file is tracked and pushed, so local and GitHub match. Only secrets and build output stay out of git.
- Work on one branch per phase (`phase-0-foundation`, `phase-1-shell`, and so on). Merge to `main` when the phase's checklist is done and CI is green on both operating systems.
- Create sub-branches off the phase branch only when the work needs them, for example for parallel tasks. Merge them back into the phase branch and delete them.

## Parallel development

- Split a phase into tasks that touch different files and run them in parallel with subagents when that is faster than doing them in order. Give each parallel task its own git worktree and sub-branch so they cannot overwrite each other.
- Agree shared interfaces (the command grammar, the broker interface, the chart spec, the database schema) before fanning out, and change them in one place only.
- Do not use subagents for small or tightly coupled changes.

## Tests

- Write tests where a bug costs money or data: order validation and limits, the command parser, chart-spec calculations, database migrations, and the mapping in each broker adapter.
- Do not write tests for layout, wiring, trivial accessors or third-party behaviour. Prefer a few tests of real behaviour over many that restate the code.
- Mutation testing is limited to the order-validation and limit-check code, run by hand before live trading is enabled. It is not part of CI.

## Code style

- Before writing a function, look for one that already does the job and reuse or extend it. Shared logic lives in one place; every broker sits behind the same interface.
- Comment only what the code cannot say: why a choice was made, or a constraint from a broker or data provider. No comments that restate the code.

## Cross-platform rules

- Everything has to work on macOS and Windows 11. CI runs on both; do not merge with either one red.
- Use npm scripts and Node scripts only. No bash, zsh or PowerShell scripts in the build or dev workflow.
- Build file paths with `node:path` and Electron's `app.getPath`. Never hard-code separators or home directories.
- Line endings are LF, enforced by `.gitattributes`.

## Secrets

- No keys, tokens or account numbers in the repo, in logs or in exports. Runtime secrets live in the OS keychain through Electron `safeStorage`.
- Credentials are per machine. A new workspace signs in again.
- The repo is public while it is being developed. Treat every commit, CI log and build artifact as readable by anyone: no account identifiers, no personal financial details, and no broker or data keys in CI.

## Trading safety

- Claude never sends an order. It fills in a ticket; fixed code validates it and the user confirms it.
- Code that reads news or other outside text must not have access to order tools.
- Test order code against a sandbox or paper account. Never run tests against a live account.
