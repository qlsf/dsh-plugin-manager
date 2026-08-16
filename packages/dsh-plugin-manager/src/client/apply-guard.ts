/**
 * Cross-module-instance apply guard for the plugin-manager client bundle
 * (same purpose as the task-board guard: a duplicated client injection must
 * never mount a second sidebar entry and panel view).
 */

declare global {
  // eslint-disable-next-line no-var
  var __dshPluginManagerApplied: boolean | undefined
}

/** Claims the plugin apply slot. Returns true when this call won the slot. */
export function claimPluginManagerApply(): boolean {
  if (globalThis.__dshPluginManagerApplied === true) return false
  globalThis.__dshPluginManagerApplied = true
  return true
}

/**
 * Releases the claim (client fiber cleanup), so a hot-reloaded bundle can
 * claim again in the same page instead of being silently dropped.
 */
export function releasePluginManagerApply(): void {
  globalThis.__dshPluginManagerApplied = undefined
}
