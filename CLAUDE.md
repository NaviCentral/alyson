# Alyson

A personal desktop trading station for stocks, ETFs and options, built with Electron, TypeScript and React for macOS and Windows 11.

## Start here

Read [docs/PLAN.md](docs/PLAN.md) before doing anything. Its Status section says which phase is in progress and what the next step is. Its Decisions section is settled; ask before going against it.

## Keeping progress in the repo

Development moves between machines and between macOS and Windows 11. Nothing outside the repo travels, including Claude's local memory, so:

- When a task is finished, tick its checkbox in `docs/PLAN.md` in the same commit as the work.
- At the end of a working session, update the Status section, add a dated line to the Log, then commit and push, even if the phase is unfinished.
- Record new decisions and open questions in `docs/PLAN.md` when they are made.
- Work on one branch per phase (`phase-0-foundation`, `phase-1-shell`, and so on). Merge to `main` when the phase's checklist is done and CI is green on both operating systems.

## Cross-platform rules

- Everything has to work on macOS and Windows 11. CI runs on both; do not merge with either one red.
- Use npm scripts and Node scripts only. No bash, zsh or PowerShell scripts in the build or dev workflow.
- Build file paths with `node:path` and Electron's `app.getPath`. Never hard-code separators or home directories.
- Line endings are LF, enforced by `.gitattributes`.

## Secrets

- No keys, tokens or account numbers in the repo, in logs or in exports. Runtime secrets live in the OS keychain through Electron `safeStorage`.
- Credentials are per machine. A new workspace signs in again.

## Trading safety

- Claude never sends an order. It fills in a ticket; fixed code validates it and the user confirms it.
- Code that reads news or other outside text must not have access to order tools.
- Test order code against a sandbox or paper account. Never run tests against a live account.
