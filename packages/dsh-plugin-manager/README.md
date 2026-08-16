# @qlsf/dsh-plugin-manager

English | [中文](README.zh.md)

Plugin manager for the DSH Web GUI: status views (enabled/disabled/failed/favorites),
Chinese plugin summaries, custom groups with drag & drop, long-press box selection,
batch operations, right-click menus, and hot enable/disable (no restart) — with three
visual styles (Constructivist / Hand-drawn Journal / Neon Terminal).

- **Host half** (`src/index.ts`): reads the live Cordis Loader, classifies built-in vs
  third-party plugins, serves `/api/dsh-plugin-manager/list|set-enabled|meta`
  (loopback-only), and toggles plugins through a managed section of
  `~/.dsh/cordis.patch.yml` (atomic write, hot-reloaded by DSH's config watcher).
- **Browser half** (`src/client/`): the manager panel UI. Groups, favorites and the
  style preference persist in `localStorage`.

```bash
pnpm install && pnpm build
node scripts/install-to-profile.mjs   # from the repository root
# restart `dsh web` once, then refresh the Web GUI
```

License: [Apache-2.0](../../LICENSE)
