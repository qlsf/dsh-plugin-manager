# @qlsf/dsh-plugin-manager

English | [中文](README.zh.md)

[![npm version](https://img.shields.io/badge/version-0.4.2-informational?logo=github)](https://github.com/qlsf/dsh-plugin-manager)
[![license](https://img.shields.io/badge/license-Apache--2.0-blue.svg)](LICENSE)
[![tests](https://img.shields.io/badge/tests-40%20passed-success.svg)](https://github.com/qlsf/dsh-plugin-manager)

> A **plugin manager for the [DSH](https://github.com/zhu1090093659/dsh) Web GUI**:
> organize the mixed plugin list into status views, Chinese summaries, custom groups,
> drag & drop, box selection, and hot enable/disable — with three visual styles.

Hot-pluggable: it mounts via `~/.dsh/cordis.patch.yml` and a profile `node_modules`
link. **No DSH source changes, no host restart for everyday use.**

## Features

- **Status views** — `All / Enabled / Disabled / Failed / Favorites` quick buttons in the
  header (with live counts); click again to return to All.
- **Third-party first** — the panel opens on third-party plugins (the ones you actually
  debug), lists them before built-ins, and the kind chips (`Third-party / All / Built-in`)
  compose with every status view.
- **Chinese summaries** — every plugin shows a ≤10-character Chinese description
  (130+ curated entries + keyword-based fallback, `src/client/descriptions.ts`).
- **Custom groups** — groups render as chips next to the kind chips; click a chip to
  view only that group. Right-click a chip for rename / delete / reorder / bulk
  enable-disable. Group data persists in `localStorage` (`dsh.pluginManager.groups.v1`).
- **Drag & drop** — drag a plugin (or a whole box-selected set) onto a group chip to
  move it. `All / Third-party / Built-in` are views, not groups — they never accept
  drops.
- **Box selection** — press and hold (or drag) on empty space to rubber-band-select
  plugins, then use the batch bar (enable / disable / move / favorite / invert / clear).
- **Right-click menus** — plugin rows (toggle, favorite, move, copy module / loader id,
  details) and group chips (bulk actions, rename, delete, reorder).
- **Hot enable / disable** — toggles write a managed section of
  `~/.dsh/cordis.patch.yml`; DSH's config watcher re-applies it within seconds —
  **no restart**. Built-in plugins ask for confirmation; third-party plugins toggle
  instantly with an Undo toast.
- **Export / import** — JSON snapshots include enable states, groups and favorites.
- **Three visual styles** — Constructivist, Hand-drawn Journal, and Neon Terminal
  (left-click the style button to pick, right-click to cycle).

## Screenshots

> TODO: add screenshots of the three styles.

## Installation

Prerequisites: Node.js ≥ 22, pnpm, and a working DSH installation.

```bash
# 1. Clone and build
git clone https://github.com/qlsf/dsh-plugin-manager.git
cd dsh-plugin-manager
pnpm install
pnpm build

# 2. Install into a profile (creates the node_modules link and writes the
#    insert row into <DSH_HOME>/cordis.patch.yml, idempotent)
node scripts/install-to-profile.mjs                 # profile: web
node scripts/install-to-profile.mjs --profile other # other profile

# 3. Restart `dsh web` once (host half), then refresh the Web GUI.
#    The sidebar shows 「插件管理 / Plugin Manager」.
```

`$DSH_HOME` overrides the default `~/.dsh` home. See
`scripts/install-to-profile.mjs` for details.

## Usage

- Click **Plugin Manager** in the sidebar to open the panel.
- Header: status buttons (Enabled / Disabled / Favorites / Failed) + style switcher +
  `···` overflow (refresh / export / import / restore defaults / select all).
- Toolbar: kind chips, group chips (`＋` creates a group), and search.
- Drag plugins onto a group chip to move them; long-press on empty space to box-select.
- Right-click rows and group chips for the full action menus.

## Project structure

```
packages/dsh-plugin-manager/
  src/index.ts            host half: loader inventory, /api routes, patch manager,
                          system-prompt announcement
  src/inventory.ts        builtin/third-party classification, guards, leaf ids
  src/patch-manager.ts    managed patch section (atomic write, YAML escaping,
                          id validation)
  src/routes.ts           /api/dsh-plugin-manager/list|set-enabled|meta
                          (loopback-only)
  src/client/             browser half: panel, groups, box selection, context
                          menus, three styles, settings card
  tests/                  40 tests: patch sections, classification, route handlers,
                          groups, box selection, jsdom panel rendering
scripts/install-to-profile.mjs   one-command installer
shared/tsdown.client.ts  vendored client-bundle preset from the dsh-web-ui family
```

## How it works

- The **host half** injects `webServer` + `systemPrompt`, reads the live Cordis Loader
  (`ctx.loader.entries()`), classifies each row, and serves the inventory over a
  loopback-only `/api` family. Enable/disable writes an id-targeted `disabled: true`
  row into the plugin-manager-managed section of `~/.dsh/cordis.patch.yml` (atomic
  temp-file + rename), which DSH's config watcher hot-reapplies.
- The **browser half** is a plain same-origin client over those routes; all UI state
  (groups, favorites, style) persists in `localStorage`.
- The client bundle is a `__ModuleLoader__` closure-factory artifact built with the
  shared tsdown preset (`shared/tsdown.client.ts`).

## Development

```bash
pnpm install       # install dependencies
pnpm build         # tsc (types) + tsdown (host lib + client bundle)
pnpm test          # vitest (40 tests)
pnpm typecheck     # tsc --noEmit
```

After changing client code, rebuild and hard-refresh the Web GUI (`Ctrl+F5`).
Host-side changes take effect on the next `dsh web` restart.

## License

[Apache-2.0](LICENSE)

## Acknowledgments

- Build preset vendored from the
  [dsh-web-ui family](https://github.com/zhu1090093659/dsh-web-ui) (`shared/`).
- The managed patch-section mechanism follows the dsh-skin-center precedent
  (atomic rewrite + config-watcher hot reload).
- Plugin inventory semantics mirror DSH's own `plugin-inventory` gateway.
