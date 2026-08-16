import { describe, expect, it } from 'vitest'
import {
  buildSnapshot,
  bundleOf,
  fiberPhaseOf,
  guardOf,
  kindOf,
  moduleShortName,
} from '../src/inventory.ts'
import type { EntryLike, LoaderLike } from '../src/loader-types.ts'

function entry(partial: Partial<EntryLike> & { id: string; name: string }): EntryLike {
  return {
    options: { id: partial.id, name: partial.name, ...(partial.options ?? {}) },
    disabled: partial.disabled ?? false,
    fiber: partial.fiber,
    ...partial,
  }
}

describe('classification', () => {
  it('classifies harness packages as builtin', () => {
    expect(kindOf('@deepseek-ai/dsh-tools')).toBe('builtin')
    expect(kindOf('cordis:include')).toBe('builtin')
    expect(kindOf('@linxin666/dsh-ssh')).toBe('plugin')
    expect(kindOf('dsh-better-sidebar')).toBe('plugin')
  })

  it('derives bundle buckets', () => {
    expect(bundleOf('@linxin666/dsh-ssh')).toBe('@linxin666')
    expect(bundleOf('cordis:include')).toBe('cordis')
    expect(bundleOf('dsh-better-sidebar')).toBe('dsh-*')
  })

  it('shortens module names for display', () => {
    expect(moduleShortName('@deepseek-ai/dsh-tools')).toBe('dsh-tools')
    expect(moduleShortName('@linxin666/dsh-client-ui-task-board')).toBe('dsh-ui-task-board')
    expect(moduleShortName('cordis:include')).toBe('include')
  })
})

describe('fiber phase projection', () => {
  it('maps fiber states to public phases', () => {
    const row = entry({ id: 'x', name: 'pkg', fiber: { state: 3 } })
    expect(fiberPhaseOf(row)).toBe('failed')
    expect(fiberPhaseOf(entry({ id: 'x', name: 'pkg' }))).toBe(null)
  })
})

describe('toggle guards', () => {
  it('blocks self, groups, and subtree containers — include children stay toggleable', () => {
    const self = entry({ id: 'include:ui-plugin-manager', name: 'pm', options: { id: 'ui-plugin-manager', name: 'pm' } })
    expect(guardOf(self, 'ui-plugin-manager')).toBe('self')
    const group = entry({ id: 'g', name: 'grp', options: { id: 'g', name: 'grp', group: true } })
    expect(guardOf(group, null)).toBe('group')
    const container = entry({ id: 'include', name: 'cordis:include', options: { id: 'include', name: 'cordis:include' }, subtree: {} })
    expect(guardOf(container, null)).toBe('nested')
    // 嵌套在 include 下的普通插件行：leaf id 即补丁目标，可切换
    const child = entry({ id: 'include:ssh', name: '@linxin666/dsh-ssh', options: { id: 'ssh', name: '@linxin666/dsh-ssh' } })
    expect(guardOf(child, null)).toBe(undefined)
    expect(guardOf(self, null)).toBe(undefined)
  })
})

describe('snapshot building', () => {
  it('skips group rows, marks managed ids, and orders builtin first', () => {
    const loader: LoaderLike = {
      entries: function* () {
        yield entry({ id: 'a', name: '@linxin666/dsh-ssh', options: { id: 'a', name: '@linxin666/dsh-ssh' } })
        yield entry({ id: 'b', name: '@deepseek-ai/dsh-tools', options: { id: 'b', name: '@deepseek-ai/dsh-tools' }, disabled: true })
        yield entry({ id: 'grp', name: 'grp', options: { id: 'grp', name: 'grp', group: true } })
      },
    }
    const snapshot = buildSnapshot(loader, new Set(['a']), null, null, '/tmp/patch.yml')
    expect(snapshot.entries.map(row => row.id)).toEqual(['b', 'a'])
    const a = snapshot.entries.find(row => row.id === 'a')
    const b = snapshot.entries.find(row => row.id === 'b')
    expect(a?.leafId).toBe('a')
    expect(a?.managed).toBe(true)
    expect(a?.kind).toBe('plugin')
    expect(b?.enabled).toBe(false)
    expect(b?.kind).toBe('builtin')
    expect(snapshot.selfId).toBe(null)
  })
})
