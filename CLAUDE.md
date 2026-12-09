# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## This checkout is a fork

- `origin` → `https://github.com/LFXiaoFei/DS-Bot.git` — push commits and branches here.
- `upstream` → `https://github.com/Fei-Craft/DS-Bot.git` — read-only source of updates; never push to it.

`main` tracks `origin/main`. To take new upstream work:

```sh
git fetch upstream
git merge upstream/main   # released code; upstream/dev holds unreleased integration work
```

The branch, pull-request, review and label conventions in `AGENTS.md` and `CONTRIBUTING.md` describe the upstream project. Follow them when work is meant for upstream; in this fork, commit and push to `origin` instead.

## What this project is

DS Bot is a team of long-lived Bots built on DeepSeek Harness (DSH), shipped in two forms:

- `ds-bot/` — the DSH plugin: a Bot team with a shared roster, Bot-to-Bot messages, group chats, memory, context parts, browser/connectors/IM, and both server- and browser-side code.
- `app/` — the Electron desktop app. It runs a pinned DSH with this plugin through `@deepseek-ai/dsh/profile-boot`, in its own profile and its own `DSH_HOME`, and can import a team from the user's DSH (read-only).

Each Bot is a long-lived identity with a saved profile (instructions, model, thinking level, folder, permissions) stored by the plugin — not a separate DSH installation profile. Its chat, each group chat and background tasks are separate DSH Sessions; long context is condensed in place or continued in a fresh part.

## Architecture

**Host entry chain.** DSH loads `ds-bot/plugin.js` (`name`/`inject` from `src/host/entry.js`). Its `apply(ctx, config)` lazily imports `index.js`, which builds the runtime object `rt` and calls every host module's `install(rt)` in the fixed `MODULES` order. There is no central event bus: each module registers its own Cordis listeners/tools/effects on `ctx` and publishes the functions other modules call onto `rt`; cross-module calls happen through `rt` at run time, never during install. `index.js:93-100` documents why the order matters (`store` → `contextRuntime` → `coordinationDb` → `ledger` → `dshAdapter` first; `privacy` before `tools`; `extraFolders` before `approvals`; usage metering after request-rewriting listeners). When adding a host module, import it in `index.js`, add it to `MODULES`, and keep that ordering contract in mind.

**State.** The team lives mainly in one JSON file, `<home>/state.json` (default `$DSH_HOME/bot`): roster, rooms, exchange log, settings. `store.js` owns it plus migrations, the home lock and Session→Bot/room indexes. The full-text chat index uses `node:sqlite` FTS5 (`chat-index.js`). Never touch the user's own DSH data from tests or the app.

**Request paths.** Model Bots use DSH's agent loop and model service. Local-agent Bots delegate tools, model access and context to an installed CLI. Auxiliary calls (memory review, context steward, handoffs, side chats, image reading) use the model service outside the agent loop. DeepSeek OCR/TTS/ASR and web search/fetch make direct service requests. Do not assume every request goes through DSH model routing.

**Client ↔ host.** `src/host/channel.js` serves the browser view and the `POST /api/bot` / `GET /api/bot/feed` endpoints. The external API/MCP gateway is under `src/host/api/` (loopback, off by default). Other bridges: `src/host/im/`, `phone.js`/`remote.js`, `local-agents/`, `browser/`, `computer/`.

**Browser UI.** `src/client/index.js` is the plugin's browser entry; `src/client/team-core/` holds the shared store/actions. Everything under `src/client/` is bundled by `scripts/build-client.mjs` into `ds-bot/client.js`. The bundle is committed so Git installs need no build step.

**Desktop app.** `app/engine/` is a pure-host `dsbot-engine` bundle that serves `app/ui/dist`; the window loads DS Bot's own frontend, not DSH Web's. `app/src/` holds the Electron main process, first-run/import/move-data and updates; `app/ui/` the renderer.

Other top-level parts: `link/` — end-to-end encrypted (Noise IK) relay and protocol; `mobile/` — Expo app and browser-remote export; `browser-plugins/` — optional browser backends; `docker/` — deployment. The plugin's `web-search.js` is an independent `auto` search provider.

**Decided designs.** Before changing behavior, read the relevant note in `docs/plans/` (index in `docs/plans/README.md`) and `docs/vision.md`. For interface work also read `docs/design/ui-standard.md`. `docs/README.md` has a compact architecture overview (Chinese) and `CONTRIBUTING.md` the path table.

## Commands

Run plugin commands in `ds-bot/`. The root has no `package.json`; `start.ps1` at the root launches the desktop app from source on Windows.

One-time setup:

```sh
npm ci                    # plugin packages and esbuild
npm ci --prefix ../link   # the phone link's packages (build and a test need them)
npm run harness           # installs @deepseek-ai/* from dev/harness/package-lock.json
```

`DSH_HARNESS` points the tests and linter at another DSH install or checkout. The test bench needs a DeepSeek Harness checkout at `../deepseek-harness` (or `DSH_HARNESS`) at the DSH version in the README.

Daily checks — a change is done when all three pass:

```sh
npm run build                          # src/client → client.js
npm test                               # unit tests; also fails if client.js is stale
node scripts/build-client.mjs --check  # generated bundle matches src/client
npm run lint                           # oxlint
```

Single test file (Node's built-in test runner; no framework):

```sh
node --import ./test/harness-resolve.mjs --test --test-timeout=120000 --test-force-exit test/about.test.js
```

On Windows, the full suite can run as `npm run test:windows` (lower concurrency).

Smoke test — required for changes to `index.js` or `src/host/`:

```sh
CONTEXT_WINDOW=100000 CHECK_RATIO=0.45 dev/bench.sh smoke 3096 8796 reset && node dev/smoke.mjs smoke 3096
dev/bench.sh smoke 3096 8796 stop
```

`dev/bench.sh` is POSIX `sh` (use Git Bash/WSL on Windows) and needs two free ports. Bench data stays in `.dsh-test-<name>/`; the mock model needs no API key.

Browser-bridge tests — required for changes under `src/host/browser/`:

```sh
npx playwright-core install --only-shell chromium   # once
npm run test:browser
```

Desktop app, from `app/`:

```sh
npm ci
npm start          # builds ui/dist first, then starts Electron
npm test
npm run pack       # dist-pack/win-unpacked, mac*, or linux-unpacked
npm run dist       # installer/AppImage/deb/zip
npm run check-packed
```

Run `npm ci` in `app/` again after changing `ds-bot/`; the app keeps a copied snapshot of the plugin while its version is unchanged. A source run on Windows can use `.\start.ps1` from the repository root, which builds the plugin and keeps throwaway data in `.ds-bot-local/`.

Tracked-file privacy/secret scan (from the repository root; needs `sh`):

```sh
mkdir -p /tmp/ds-bot-tree && git archive HEAD | tar -x -C /tmp/ds-bot-tree && node scripts/scan.mjs /tmp/ds-bot-tree
```

## Repo-specific rules

1. **Build on DSH; never patch it.** Use documented plugin APIs and the documented app entry points. Do not depend on files inside a DSH install. If a capability is missing from DSH, stop and say so rather than patching around it.
2. **`ds-bot/client.js` is generated.** Edit `src/client/`, run `npm run build`, and commit both files. Never hand-edit `client.js`.
3. **Never create parallel UI primitives.** In `src/client/` and `app/ui/src/`, reuse the canonical carriers from `ds-bot/src/client/ui/`: `DynamicIsland`, `ActionCard`/`SettledCard`/`CardShell`/`CardDock`, `Slider`, `Dialog`, `PopoverMenu`, and `controls.js`. Do not add hand-rolled cards, top popups/banners, range sliders, `role="switch"` switches, native `<select>` or modal dialogs. Colors come from `--bt-*` variables, corner radii from the allowed step list, and motion springs from `motion.js`. Enforced by `test/ui-architecture-guard.test.js` and `test/style-debt.test.js`; when removing a listed legacy deviation, refresh the list with `node scripts/style-debt.mjs --write`.
4. **Keep tests away from real data.** Use the mock model (`dev/mock-llm.mjs`) and bench data under `.dsh-test-<name>/`. Never point a test at `~/.dsh`, at the desktop app's data, or at a DSH the user runs. The app's import only reads the user's DSH and never writes there.
5. **No secrets, no copied material.** Never commit/print API keys, tokens, cookies or `DSH_HOME` contents. DS Bot's own interface must be original work; third-party products it connects to may use their official logo, listed in `NOTICE`.
6. **Comments explain only non-obvious reasons** — a hidden constraint, invariant or workaround. Do not narrate what the code does.

Commit messages are English, imperative subject, with the reason in the body. The requester is the commit author; do not set an AI agent/bot as author or committer, and do not add AI `Co-authored-by` lines (human issue/idea credit is covered in `CONTRIBUTING.md`).
