import { describe, expect, it } from 'vitest'
import {
  assignPlugin,
  createGroup,
  deleteGroup,
  emptyGroupState,
  groupCountOf,
  groupIdOf,
  mergeImportedGroups,
  moveGroup,
  parseGroupState,
  setCollapsed,
  toggleFavorite,
  GROUP_STORAGE_KEY,
  loadGroupState,
  renameGroup,
  saveGroupState,
  type GroupState,
} from '../src/client/groups.ts'

/** 内存版 Storage 假件。 */
function memoryStorage(): Storage {
  const map = new Map<string, string>()
  return {
    get length() { return map.size },
    clear: () => { map.clear() },
    getItem: key => map.get(key) ?? null,
    key: index => [...map.keys()][index] ?? null,
    removeItem: key => { map.delete(key) },
    setItem: (key, value) => { map.set(key, value) },
  } as Storage
}

describe('group store', () => {
  it('starts empty and round-trips through storage', () => {
    const storage = memoryStorage()
    expect(loadGroupState(storage)).toEqual(emptyGroupState())
    let state = createGroup(emptyGroupState(), '效率工具')
    state = createGroup(state, '开发')
    saveGroupState(state, storage)
    const loaded = loadGroupState(storage)
    expect(loaded.groups.map(group => group.name)).toEqual(['效率工具', '开发'])
    expect(storage.getItem(GROUP_STORAGE_KEY)).toContain('效率工具')
  })

  it('dedupes group names with a numbered suffix', () => {
    let state = createGroup(emptyGroupState(), '效率')
    state = createGroup(state, '效率')
    state = createGroup(state, '效率')
    expect(state.groups.map(group => group.name)).toEqual(['效率', '效率·2', '效率·3'])
  })

  it('assigns, unassigns, and counts plugins', () => {
    let state = createGroup(emptyGroupState(), '开发')
    const groupId = state.groups[0].id
    state = assignPlugin(state, 'ssh', groupId)
    state = assignPlugin(state, 'pet', groupId)
    expect(groupIdOf(state, 'ssh')).toBe(groupId)
    expect(groupIdOf(state, 'unknown')).toBe(null)
    expect(groupCountOf(state, groupId, ['ssh', 'pet', 'other'])).toBe(2)
    state = assignPlugin(state, 'ssh', null)
    expect(groupIdOf(state, 'ssh')).toBe(null)
    // 归属到不存在的分组 = 不变更
    const before: GroupState = state
    state = assignPlugin(state, 'pet', 'nope')
    expect(state).toBe(before)
  })

  it('renames and deletes groups (plugins return to ungrouped)', () => {
    let state = createGroup(emptyGroupState(), '旧名')
    const groupId = state.groups[0].id
    state = assignPlugin(state, 'ssh', groupId)
    state = renameGroup(state, groupId, '新名')
    expect(state.groups[0].name).toBe('新名')
    state = deleteGroup(state, groupId)
    expect(state.groups).toEqual([])
    expect(groupIdOf(state, 'ssh')).toBe(null)
  })

  it('toggles favorites and collapse state', () => {
    let state = emptyGroupState()
    state = toggleFavorite(state, 'ssh')
    state = toggleFavorite(state, 'pet')
    expect(state.favorites).toEqual(['ssh', 'pet'])
    state = toggleFavorite(state, 'ssh')
    expect(state.favorites).toEqual(['pet'])
    state = createGroup(state, '开发')
    const groupId = state.groups[0].id
    state = setCollapsed(state, groupId, true)
    expect(state.collapsed).toEqual([groupId])
    state = setCollapsed(state, groupId, false)
    expect(state.collapsed).toEqual([])
  })

  it('moves groups up and down', () => {
    let state = createGroup(emptyGroupState(), 'A')
    state = createGroup(state, 'B')
    state = createGroup(state, 'C')
    const ids = state.groups.sort((a, b) => a.order - b.order).map(g => g.id)
    state = moveGroup(state, ids[2], -1)
    const afterUp = [...state.groups].sort((a, b) => a.order - b.order).map(g => g.id)
    expect(afterUp).toEqual([ids[0], ids[2], ids[1]])
    state = moveGroup(state, ids[0], 1)
    const afterDown = [...state.groups].sort((a, b) => a.order - b.order).map(g => g.id)
    expect(afterDown).toEqual([ids[2], ids[0], ids[1]])
    // 越界移动 = 不变
    const frozen = state
    state = moveGroup(state, ids[2], -1)
    expect(state).toBe(frozen)
  })

  it('merges imported group data (dedupe names, validate assignments)', () => {
    let current = createGroup(emptyGroupState(), '效率')
    current = toggleFavorite(current, 'ssh')
    const incoming = parseGroupState({
      groups: [
        { id: 'g-x', name: '效率', order: 1 },
        { id: current.groups[0].id, name: '效率·2', order: 2 },
      ],
      assignments: { ssh: 'g-x', pet: 'g-x' },
      favorites: ['pet', 'task'],
    })
    const merged = mergeImportedGroups(current, incoming)
    expect(merged.groups.map(g => g.name).sort()).toEqual(['效率', '效率·2'].sort())
    expect(merged.assignments['ssh']).toBe('g-x')
    expect(merged.assignments['pet']).toBe('g-x')
    expect(merged.favorites).toEqual(['ssh', 'pet', 'task'])
  })

  it('falls back to empty on corrupted payloads', () => {
    const storage = memoryStorage()
    storage.setItem(GROUP_STORAGE_KEY, 'not-json')
    expect(loadGroupState(storage)).toEqual(emptyGroupState())
    storage.setItem(GROUP_STORAGE_KEY, JSON.stringify({ groups: [{ id: 'g', name: 42, order: 'x' }], assignments: 'bad' }))
    expect(loadGroupState(storage)).toEqual(emptyGroupState())
    // 归属指向不存在的分组 → 丢弃
    storage.setItem(GROUP_STORAGE_KEY, JSON.stringify({ groups: [{ id: 'g1', name: 'ok', order: 1 }], assignments: { ssh: 'ghost' } }))
    expect(loadGroupState(storage).assignments).toEqual({})
  })
})
