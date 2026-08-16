/**
 * Wire contract between the host half (routes.ts) and the browser half
 * (client/api.ts). Pure types only — imported by both halves, bundled into
 * each, no runtime identity to share.
 */

/** API path family under /api (same-origin fetch from the panel). */
export const PM_API = {
  /** GET — current inventory snapshot. */
  list: '/api/dsh-plugin-manager/list',
  /** POST {id, enabled} — hot-toggle one entry through the managed patch section. */
  setEnabled: '/api/dsh-plugin-manager/set-enabled',
  /** GET — patch path + managed id set + self id (UI warnings). */
  meta: '/api/dsh-plugin-manager/meta',
} as const

/** Lifecycle state of an entry's root Fiber, or null when it has no live root Fiber. */
export type PluginFiberPhase =
  | 'pending'
  | 'loading'
  | 'active'
  | 'failed'
  | 'unloading'
  | null

/** Provenance class derived from the module specifier. */
export type PluginKind = 'builtin' | 'plugin'

/** Why an entry's enable toggle is blocked, when it is. */
export type PluginRowGuard = 'self' | 'group' | 'nested'

/** One loader entry as the panel renders it. */
export interface PluginRow {
  /** Full Loader entry id (namespaced when the entry lives in a nested tree). */
  id: string
  /** Leaf id inside the include's config list — the id a patch row targets. */
  leafId: string
  /** Exact module specifier imported by the Loader entry. */
  name: string
  /** Compact display name derived from the specifier. */
  shortName: string
  /** builtin (@deepseek-ai/*, cordis:*) or third-party plugin. */
  kind: PluginKind
  /** Coarse bundle/author bucket the UI groups by. */
  bundle: string
  /** Effective Loader enablement, including disabled ancestor groups. */
  enabled: boolean
  /** True when the current enabled state comes from the plugin-manager's managed patch section. */
  managed: boolean
  /** Block reason when the toggle must be disabled; undefined = toggleable. */
  guard?: PluginRowGuard
  fiberPhase: PluginFiberPhase
}

/** Point-in-time inventory returned by GET /list. */
export interface PluginManagerSnapshot {
  entries: PluginRow[]
  /** Absolute path of the patch file the managed section lives in. */
  patchPath: string
  /** Loader id of this plugin's own entry (never toggleable). */
  selfId: string | null
  generatedAt: number
}

/** POST /set-enabled request body. */
export interface SetEnabledRequest {
  id: string
  enabled: boolean
}

/** POST /set-enabled success payload. */
export interface SetEnabledResult {
  ok: true
  id: string
  enabled: boolean
  /** Row state after the write (hot reload may still be in flight). */
  managedIds: string[]
}

/** GET /meta payload. */
export interface PluginManagerMeta {
  patchPath: string
  managedIds: string[]
  selfId: string | null
}
