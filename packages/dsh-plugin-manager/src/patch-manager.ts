/**
 * Managed patch-section owner for ~/.dsh/cordis.patch.yml — the
 * skin-center-proven mechanism, re-implemented for plugin enablement:
 * the section carries one `disabled: true` row per entry the user disabled
 * (enabling = removing the row, reverting to the composition default), the
 * dsh config watcher hot-reloads the file within seconds, and a crash-safe
 * atomic rewrite guarantees the boot patch is never half-written.
 * Pure functions + injectable paths so tests run without a real harness home.
 */

import { chmodSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, dirname, join } from 'node:path'

/** Managed patch-section delimiters (single authority boundaries). */
export const MANAGED_START = '# --- dsh-plugin-manager managed (auto-generated; do not edit) ---'
export const MANAGED_END = '# --- end dsh-plugin-manager managed ---'

/**
 * First non-blank string in a list of candidate values. Whitespace-only
 * values (including environment variables set to spaces) count as unset.
 */
export function firstNonBlank(...values: Array<string | undefined>): string | undefined {
  for (const value of values) {
    if (typeof value === 'string') {
      const trimmed = value.trim()
      if (trimmed !== '') return trimmed
    }
  }
  return undefined
}

/**
 * Resolve the DSH harness home exactly like the dsh launcher:
 *  - an injected `home` option (tests pass a throwaway HOME) maps to
 *    `<home>/.dsh`;
 *  - otherwise a trimmed non-empty `$DSH_HOME` is the harness home directly
 *    (dsh's `resolveDshHome()` contract — the env var already points at the
 *    `.dsh` directory, so no suffix is appended);
 *  - otherwise `homedir()/.dsh`.
 */
export function resolveHarnessHome(
  home?: string,
  env: Record<string, string | undefined> = process.env,
): string {
  if (home !== undefined) return join(home, '.dsh')
  return firstNonBlank(env.DSH_HOME) ?? join(homedir(), '.dsh')
}

/** Absolute path of the home-level user patch file the manager owns a section of. */
export function patchPathOf(home?: string): string {
  return join(resolveHarnessHome(home), 'cordis.patch.yml')
}

/** Legal loader entry id charset (ids the managed section may name). */
export const MANAGED_ID_RE = /^[A-Za-z0-9][A-Za-z0-9_:.@-]*$/

/** YAML single-quoted scalar: a literal single quote doubles. */
export function yamlSingleQuote(value: string): string {
  return `'${value.replace(/'/g, "''")}'`
}

/** Inverse of {@link yamlSingleQuote}: unquotes a single-quoted scalar ('' -> '). */
export function yamlSingleUnquote(value: string): string {
  return value.replace(/''/g, "'")
}

/**
 * Extract the managed section from raw patch text.
 * @throws on an unterminated section — a malformed boot patch must fail
 *   loudly, never be silently half-written.
 * @returns managed id set and the section text ('' when absent).
 */
export function parseManaged(patch: string): { ids: Set<string>; section: string } {
  const start = patch.indexOf(MANAGED_START)
  if (start === -1) return { ids: new Set(), section: '' }
  const end = patch.indexOf(MANAGED_END, start)
  if (end === -1) throw new Error('managed plugin-manager section is unterminated; fix ~/.dsh/cordis.patch.yml')
  const section = patch.slice(start, end + MANAGED_END.length)
  const ids = new Set<string>()
  // Ids are written as single-quoted scalars; tolerate bare scalars too.
  for (const match of section.matchAll(/^\s*- id:\s*(.+?)\s*$/gm)) {
    let raw = match[1]
    if (raw.startsWith("'") && raw.endsWith("'") && raw.length >= 2) {
      raw = raw.slice(1, -1)
      ids.add(yamlSingleUnquote(raw))
    } else {
      ids.add(raw.replace(/^"|"$/g, ''))
    }
  }
  return { ids, section }
}

/** Remove the managed section. @throws on an unterminated section (see parseManaged). */
export function stripManaged(patch: string): string {
  const start = patch.indexOf(MANAGED_START)
  if (start === -1) return patch
  const end = patch.indexOf(MANAGED_END, start)
  if (end === -1) throw new Error('managed plugin-manager section is unterminated; fix ~/.dsh/cordis.patch.yml')
  return patch.slice(0, start) + patch.slice(end + MANAGED_END.length)
}

/**
 * Render the managed section for a set of disabled ids (single-quoted
 * scalars, so an id can never break out of the row).
 */
export function renderManaged(disabledIds: ReadonlySet<string>): string {
  const lines = [MANAGED_START]
  const ordered = [...disabledIds].sort()
  for (const id of ordered) {
    // A hostile id (newline / quote / control char) could break out of the
    // YAML row — refuse it instead of rendering it.
    if (!MANAGED_ID_RE.test(id)) throw new Error(`refusing to render invalid loader entry id: ${JSON.stringify(id)}`)
    lines.push(`- id: ${yamlSingleQuote(id)}`, '  disabled: true')
  }
  lines.push(MANAGED_END)
  return lines.join('\n')
}

/**
 * Replace the managed section of a patch document. Ids the caller could not
 * see are dropped with the old section — callers pass the full desired set.
 */
export function rewritePatch(patch: string, disabledIds: ReadonlySet<string>): string {
  const base = stripManaged(patch)
  const section = renderManaged(disabledIds)
  const tail = base.replace(/\s+$/, '')
  if (tail.length === 0) return section
  return tail + '\n\n' + section
}

/** Read the patch file; a missing file means \"no layer\" (empty text). */
export function readPatchFile(filePath: string): string {
  try {
    return readFileSync(filePath, 'utf8')
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return ''
    throw error
  }
}

/**
 * Atomic replace: write a sibling temp file then rename over the target, so a
 * crash mid-write can never leave a half-written boot patch and the config
 * watcher only ever sees complete content (the skin-center/CLI strategy).
 * Creates the parent dir if missing, preserves the target's existing
 * permission bits, and uses a fresh mkdtemp directory (same dir as the
 * target) so concurrent writers can never preempt the same temp name.
 */
export function writePatchAtomic(filePath: string, next: string): void {
  const dir = dirname(filePath)
  mkdirSync(dir, { recursive: true })
  let previousMode: number | undefined
  try {
    previousMode = statSync(filePath).mode & 0o777
  } catch {
    previousMode = undefined
  }
  const tmpDir = mkdtempSync(join(dir, `${basename(filePath)}.tmp-`))
  const tmp = join(tmpDir, basename(filePath))
  try {
    writeFileSync(tmp, next, { flag: 'wx' })
    chmodSync(tmp, previousMode ?? 0o600)
    renameSync(tmp, filePath)
  } catch (error) {
    try { rmSync(tmpDir, { recursive: true, force: true }) } catch {}
    throw error
  }
  try { rmSync(tmpDir, { recursive: true, force: true }) } catch {}
}

/**
 * Toggle one entry's enabled state through the managed section.
 * Disabling adds a `disabled: true` row; enabling removes the row so the
 * entry reverts to its composition default. Other managed rows are kept.
 * @returns the new managed id set.
 */
export function setEntryEnabled(
  filePath: string,
  id: string,
  enabled: boolean,
): Set<string> {
  const patch = readPatchFile(filePath)
  const { ids } = parseManaged(patch)
  if (enabled) ids.delete(id)
  else ids.add(id)
  writePatchAtomic(filePath, rewritePatch(patch, ids))
  return ids
}
