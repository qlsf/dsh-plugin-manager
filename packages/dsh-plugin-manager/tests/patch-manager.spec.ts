import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  MANAGED_END,
  MANAGED_START,
  parseManaged,
  patchPathOf,
  readPatchFile,
  renderManaged,
  rewritePatch,
  resolveHarnessHome,
  setEntryEnabled,
  stripManaged,
  yamlSingleQuote,
  yamlSingleUnquote,
} from '../src/patch-manager.ts'

const OTHER = [
  '# --- dsh-skin managed (auto-generated; do not edit) ---',
  '- id: ui-skin-miku',
  '  disabled: true',
  '# --- end dsh-skin managed ---',
].join('\n')

describe('patch-manager sections', () => {
  it('parses an absent section as empty', () => {
    const { ids, section } = parseManaged(OTHER)
    expect(ids.size).toBe(0)
    expect(section).toBe('')
  })

  it('parses single-quoted ids, unescaping doubled quotes', () => {
    const patch = [OTHER, MANAGED_START, "- id: 'a''b'", '  disabled: true', MANAGED_END].join('\n')
    const { ids } = parseManaged(patch)
    expect([...ids]).toEqual(["a'b"])
  })

  it('throws on an unterminated section', () => {
    expect(() => parseManaged(OTHER + '\n' + MANAGED_START)).toThrow(/unterminated/)
    expect(() => stripManaged(OTHER + '\n' + MANAGED_START)).toThrow(/unterminated/)
  })

  it('strips and re-renders a roundtrip without touching other content', () => {
    const patch = rewritePatch(OTHER, new Set(['tool-bash', 'ssh']))
    expect(patch).toContain(OTHER)
    const { ids } = parseManaged(patch)
    expect([...ids].sort()).toEqual(['ssh', 'tool-bash'])
    expect(patch.indexOf(MANAGED_START)).toBeGreaterThan(patch.indexOf('# --- dsh-skin managed'))
  })

  it('renders nothing but markers for an empty set', () => {
    expect(renderManaged(new Set())).toBe([MANAGED_START, MANAGED_END].join('\n'))
  })

  it('refuses ids that could break out of the YAML row', () => {
    expect(() => rewritePatch('', new Set(["x'\n- id: evil"]))).toThrow(/invalid loader entry id/)
    expect(() => renderManaged(new Set(['ok\"id']))).toThrow(/invalid loader entry id/)
    expect(renderManaged(new Set(['ok-id', 'a.b:c@2']))).toContain("- id: 'ok-id'") 
  })
})

describe('patch-manager file operations', () => {
  it('resolves the harness home from $DSH_HOME or homedir', () => {
    expect(resolveHarnessHome('/tmp/home', {})).toBe(join('/tmp/home', '.dsh'))
    expect(resolveHarnessHome(undefined, { DSH_HOME: 'C:/x/.dsh' })).toBe('C:/x/.dsh')
    expect(patchPathOf('/tmp/home')).toBe(join('/tmp/home', '.dsh', 'cordis.patch.yml'))
  })

  it('reads a missing patch file as empty text', () => {
    expect(readPatchFile(join(mkdtempSync(join(tmpdir(), 'pm-test-')), 'nope.yml'))).toBe('')
  })

  it('toggles entries atomically and keeps other content intact', () => {
    const dir = mkdtempSync(join(tmpdir(), 'pm-test-'))
    try {
      const path = join(dir, 'cordis.patch.yml')
      // First write: disable
      setEntryEnabled(path, 'ssh', false)
      let text = readFileSync(path, 'utf8')
      expect(text).toContain("- id: 'ssh'")
      expect(text).toContain('disabled: true')
      // Second write: disable another + re-enable the first
      setEntryEnabled(path, 'tool-bash', false)
      setEntryEnabled(path, 'ssh', true)
      text = readFileSync(path, 'utf8')
      expect(text).toContain("- id: 'tool-bash'")
      expect(text).not.toContain("- id: 'ssh'")
      expect(parseManaged(text).ids.size).toBe(1)
      // Temp dirs are cleaned up (atomic strategy)
      expect(readdirSync(dir).filter(name => name.includes('cordis.patch.yml.tmp-'))).toEqual([])
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})

describe('yaml scalar helpers', () => {
  it('single-quotes and unquotes symmetrically', () => {
    for (const value of ['plain', "a'b", 'quote"d', '中文']) {
      expect(yamlSingleUnquote(yamlSingleQuote(value).slice(1, -1))).toBe(value)
    }
  })
})
