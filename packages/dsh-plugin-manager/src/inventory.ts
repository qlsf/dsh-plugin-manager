/**
 * Loader-tree projection for the manager panel: one row per non-group entry
 * with a builtin/plugin provenance class, a coarse bundle bucket, and the
 * guard reasons that block the enable toggle.
 */

import type { EntryLike, LoaderLike } from './loader-types.ts'
import type {
  PluginFiberPhase,
  PluginKind,
  PluginManagerSnapshot,
  PluginRow,
  PluginRowGuard,
} from './protocol.ts'

/** FiberState is a cross-package const enum — mirror its numeric values at runtime. */
const FIBER_STATE = {
  PENDING: 0,
  LOADING: 1,
  ACTIVE: 2,
  FAILED: 3,
  DISPOSED: 4,
  UNLOADING: 5,
} as const

/** Complete public projection of Cordis Fiber states. */
const FIBER_PHASE: Record<number, PluginFiberPhase> = {
  [FIBER_STATE.PENDING]: 'pending',
  [FIBER_STATE.LOADING]: 'loading',
  [FIBER_STATE.ACTIVE]: 'active',
  [FIBER_STATE.FAILED]: 'failed',
  [FIBER_STATE.DISPOSED]: null,
  [FIBER_STATE.UNLOADING]: 'unloading',
}

/** Fiber phase of an entry, or null when it has no live root Fiber. */
export function fiberPhaseOf(entry: EntryLike): PluginFiberPhase {
  return entry.fiber === undefined ? null : FIBER_PHASE[entry.fiber.state] ?? null
}

/** Provenance class: the harness's own packages count as builtin, everything else is a third-party plugin. */
export function kindOf(moduleName: string): PluginKind {
  if (moduleName.startsWith('cordis:')) return 'builtin'
  if (moduleName.startsWith('@deepseek-ai/')) return 'builtin'
  return 'plugin'
}

/** Coarse author/scope bucket the UI groups by. */
export function bundleOf(moduleName: string): string {
  if (moduleName.startsWith('@')) return moduleName.slice(0, moduleName.indexOf('/'))
  if (moduleName.startsWith('cordis:')) return 'cordis'
  const dash = moduleName.indexOf('-')
  return dash > 0 ? moduleName.slice(0, dash + 1).replace(/-$/, '-*') : moduleName
}

/**
 * Compact a module specifier for display without guessing whether its Loader
 * id was generated.
 */
export function moduleShortName(moduleName: string): string {
  const unscoped = moduleName.startsWith('@')
    ? moduleName.slice(moduleName.indexOf('/') + 1)
    : moduleName
  return unscoped
    .replace(/^cordis:/, '')
    .replace(/^cordis-plugin-/, '')
    .replace(/^dsh-(?:host-|client-)?/, 'dsh-')
}

/**
 * Why the toggle for this entry must be disabled, when it must.
 * - self: this plugin's own row (disabling it would dispose the fiber
 *   handling the very request);
 * - group: the row is a nested entry group, not a plugin;
 * - nested: the row owns a nested entry tree (a group container like the
 *   root include) — its children are managed individually.
 * Include children are NOT guarded here: their leaf ids are what patch rows
 * target (the include indexes its whole config list, nested groups included).
 */
export function guardOf(entry: EntryLike, selfLeafId: string | null): PluginRowGuard | undefined {
  if (entry.options.group) return 'group'
  if (selfLeafId !== null && entry.options.id === selfLeafId) return 'self'
  if (entry.subtree !== undefined) return 'nested'
  return undefined
}

/** One inventory row for an entry (display + state + guard). */
export function rowOf(entry: EntryLike, managedIds: ReadonlySet<string>, selfLeafId: string | null): PluginRow {
  const name = entry.options.name
  return {
    id: entry.id,
    leafId: entry.options.id,
    name,
    shortName: moduleShortName(name),
    kind: kindOf(name),
    bundle: bundleOf(name),
    enabled: !entry.disabled,
    managed: managedIds.has(entry.options.id),
    guard: guardOf(entry, selfLeafId),
    fiberPhase: fiberPhaseOf(entry),
  }
}

/**
 * Build the current snapshot directly from the live Loader (read on every
 * call — the Loader already maintains entry/fiber state, a cache would only
 * add a second lifecycle truth to keep synchronized).
 */
export function buildSnapshot(
  loader: LoaderLike,
  managedIds: ReadonlySet<string>,
  selfLeafId: string | null,
  selfId: string | null,
  patchPath: string,
): PluginManagerSnapshot {
  const entries: PluginRow[] = []
  for (const entry of loader.entries()) {
    if (entry.options.group) continue
    entries.push(rowOf(entry, managedIds, selfLeafId))
  }
  // Builtin rows first (stable loader order inside each class) — the panel
  // renders the builtin/plugin split, this order also powers export files.
  entries.sort((a, b) => {
    const ka = a.kind === 'builtin' ? 0 : 1
    const kb = b.kind === 'builtin' ? 0 : 1
    return ka - kb
  })
  return { entries, patchPath, selfId, generatedAt: Date.now() }
}
