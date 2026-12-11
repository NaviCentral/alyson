# Alyson

A personal desktop trading station for stocks, ETFs and options, for macOS (Apple silicon) and Windows 11 (x64).

The plan, the decisions behind it and current progress are in [docs/PLAN.md](docs/PLAN.md).

## Setting up a workspace

Do this once on each machine. After that, `git pull` and `npm ci` are enough.

### macOS

1. Install [Homebrew](https://brew.sh) if it is not there, then fnm, which installs the Node version the project pins:

   ```sh
   brew install fnm
   ```

2. Add this line to the end of `~/.zshrc`, then open a new terminal:

   ```sh
   eval "$(fnm env --use-on-cd --shell zsh)"
   ```

3. Continue with **Both systems** below.

### Windows 11

1. In PowerShell, install Git and fnm:

   ```powershell
   winget install Git.Git Schniz.fnm
   ```

2. Open a new PowerShell window and add fnm to your profile:

   ```powershell
   if (!(Test-Path $PROFILE)) { New-Item $PROFILE -Force }
   Add-Content $PROFILE 'fnm env --use-on-cd --shell powershell | Out-String | Invoke-Expression'
   ```

3. Open a new PowerShell window and continue with **Both systems** below.

### Both systems

1. Get the code and the pinned Node version:

   ```sh
   git clone https://github.com/NaviCentral/alyson.git
   cd alyson
   fnm install
   fnm use
   npm ci
   ```

   `fnm install` reads the Node version from `.nvmrc` but does not switch to it; `fnm use` does. After that, fnm switches automatically whenever a terminal enters the folder. If `npm ci` stops with `EBADENGINE`, the terminal is on the wrong Node: run `fnm use` and try again.

2. Sign in to Claude Code on the machine once, with your Claude subscription. The app uses that login; it does not need an API key. If `ANTHROPIC_API_KEY` is set in your environment the app ignores it.

3. Check that everything works:

   ```sh
   npm run self-test
   ```

   It prints three results, `sqlite`, `claude-binary` and `claude-login`, and each should say `"ok": true`. The last one sends Claude a one-word prompt.

## Commands

| Command                      | What it does                                                            |
| ---------------------------- | ----------------------------------------------------------------------- |
| `npm run dev`                | Run the app with live reload                                            |
| `npm run check`              | Typecheck, lint, format check and tests, the same checks CI runs        |
| `npm run format`             | Reformat the code                                                       |
| `npm run self-test`          | Build, then run the foundation checks without opening a window          |
| `npm run dist`               | Build the installer for this system into `release/<version>/`           |
| `npm run self-test:packaged` | Run the foundation checks against the installed app built by `dist`     |

Installers are about 256 MB, mostly the Claude Code runtime the app carries.

## Installers from CI

Every push builds both installers on GitHub Actions; they are attached to the run for 14 days. They are not signed with a developer certificate, so the first launch shows a warning:

- **macOS:** open the app once, then go to System Settings, Privacy & Security, and choose **Open Anyway**.
- **Windows:** on the SmartScreen prompt choose **More info**, then **Run anyway**.

An installer built on the same machine with `npm run dist` opens without the warning.
