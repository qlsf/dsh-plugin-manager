/**
 * 自定义分组模型 v2：分组 + 插件归属 + 收藏 + 折叠状态。
 * 持久化在浏览器 localStorage（键 dsh.pluginManager.groups.v1，
 * 向后兼容 v1：缺失字段回落到空）。纯函数负责所有变更。
 */

/** 一个用户分组。 */
export interface PluginGroup {
  /** 稳定 id。 */
  id: string
  /** 分组名。 */
  name: string
  /** 创建顺序（排序依据，可被上下移调整）。 */
  order: number
}

/** 完整分组状态：分组列表 + 归属 + 收藏 + 折叠。 */
export interface GroupState {
  groups: PluginGroup[]
  /** leafId → 分组 id；缺省 = 未分组。 */
  assignments: Record<string, string>
  /** 收藏的插件 leafId（按收藏先后排序，面板顶部「收藏」区）。 */
  favorites: string[]
  /** 折叠的分组 id（默认全展开）。 */
  collapsed: string[]
}

/** localStorage 键。 */
export const GROUP_STORAGE_KEY = 'dsh.pluginManager.groups.v1'

/** 生成稳定分组 id。 */
export function newGroupId(): string {
  return `g-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
}

/** 空分组状态。 */
export function emptyGroupState(): GroupState {
  return { groups: [], assignments: {}, favorites: [], collapsed: [] }
}

/** 读取持久化状态；非法数据回落到空状态（v1 兼容：缺字段补空）。 */
export function loadGroupState(storage: Pick<Storage, 'getItem'> = window.localStorage): GroupState {
  try {
    const raw = storage.getItem(GROUP_STORAGE_KEY)
    if (raw === null) return emptyGroupState()
    return parseGroupState(JSON.parse(raw))
  } catch {
    return emptyGroupState()
  }
}

/**
 * 解析任意 JSON 值为分组状态（导出快照导入用）；非法数据回落到空状态。
 */
export function parseGroupState(parsed: unknown): GroupState {
  if (typeof parsed !== 'object' || parsed === null) return emptyGroupState()
  const record = parsed as Record<string, unknown>
  const groups = Array.isArray(record.groups)
    ? record.groups.filter((group): group is PluginGroup => {
      if (typeof group !== 'object' || group === null) return false
      const g = group as Record<string, unknown>
      return typeof g.id === 'string' && typeof g.name === 'string' && typeof g.order === 'number'
    })
    : []
  const assignments: Record<string, string> = {}
  if (typeof record.assignments === 'object' && record.assignments !== null) {
    for (const [leafId, groupId] of Object.entries(record.assignments as Record<string, unknown>)) {
      if (typeof groupId === 'string' && groups.some(group => group.id === groupId)) {
        assignments[leafId] = groupId
      }
    }
  }
  const strings = (value: unknown): string[] => Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : []
  return { groups, assignments, favorites: strings(record.favorites), collapsed: strings(record.collapsed) }
}

/** 保存分组状态。 */
export function saveGroupState(state: GroupState, storage: Pick<Storage, 'setItem'> = window.localStorage): void {
  try {
    storage.setItem(GROUP_STORAGE_KEY, JSON.stringify(state))
  } catch {
    // 存储满/禁用时静默：分组仅在本次会话内生效。
  }
}

/** 新建分组（重名追加序号）。 */
export function createGroup(state: GroupState, name: string): GroupState {
  const trimmed = name.trim()
  if (trimmed.length === 0) return state
  let finalName = trimmed.slice(0, 12)
  let index = 2
  while (state.groups.some(group => group.name === finalName)) {
    finalName = `${trimmed.slice(0, 10)}·${index}`
    index += 1
  }
  const maxOrder = state.groups.reduce((max, group) => Math.max(max, group.order), 0)
  return {
    ...state,
    groups: [...state.groups, { id: newGroupId(), name: finalName, order: maxOrder + 1 }],
  }
}

/** 重命名分组。 */
export function renameGroup(state: GroupState, groupId: string, name: string): GroupState {
  const trimmed = name.trim()
  if (trimmed.length === 0) return state
  const existing = state.groups.find(group => group.id === groupId)
  if (existing === undefined) return state
  let finalName = trimmed.slice(0, 12)
  let index = 2
  while (state.groups.some(group => group.id !== groupId && group.name === finalName)) {
    finalName = `${trimmed.slice(0, 10)}·${index}`
    index += 1
  }
  return {
    ...state,
    groups: state.groups.map(group => group.id === groupId ? { ...group, name: finalName } : group),
  }
}

/** 删除分组：组内插件回到未分组。 */
export function deleteGroup(state: GroupState, groupId: string): GroupState {
  if (!state.groups.some(group => group.id === groupId)) return state
  const assignments: Record<string, string> = {}
  for (const [leafId, assigned] of Object.entries(state.assignments)) {
    if (assigned !== groupId) assignments[leafId] = assigned
  }
  return {
    groups: state.groups.filter(group => group.id !== groupId),
    assignments,
    favorites: state.favorites,
    collapsed: state.collapsed.filter(id => id !== groupId),
  }
}

/** 把插件移动到分组（groupId = null 表示未分组）。 */
export function assignPlugin(state: GroupState, leafId: string, groupId: string | null): GroupState {
  if (groupId !== null && !state.groups.some(group => group.id === groupId)) return state
  const assignments = { ...state.assignments }
  if (groupId === null) {
    delete assignments[leafId]
  } else {
    assignments[leafId] = groupId
  }
  return { ...state, assignments }
}

/** 切换收藏。@returns 新状态。 */
export function toggleFavorite(state: GroupState, leafId: string): GroupState {
  const favorites = state.favorites.includes(leafId)
    ? state.favorites.filter(id => id !== leafId)
    : [...state.favorites, leafId]
  return { ...state, favorites }
}

/** 设置分组折叠状态。 */
export function setCollapsed(state: GroupState, groupId: string, collapsed: boolean): GroupState {
  const next = collapsed
    ? state.collapsed.includes(groupId) ? state.collapsed : [...state.collapsed, groupId]
    : state.collapsed.filter(id => id !== groupId)
  return { ...state, collapsed: next }
}

/** 分组上移/下移（交换 order）。 */
export function moveGroup(state: GroupState, groupId: string, direction: -1 | 1): GroupState {
  const sorted = [...state.groups].sort((a, b) => a.order - b.order)
  const index = sorted.findIndex(group => group.id === groupId)
  if (index < 0) return state
  const target = index + direction
  if (target < 0 || target >= sorted.length) return state
  const a = sorted[index]
  const b = sorted[target]
  return {
    ...state,
    groups: state.groups.map(group => group.id === a.id ? { ...group, order: b.order } : group.id === b.id ? { ...group, order: a.order } : group),
  }
}

/**
 * 合并导入的分组数据（导出快照里的 groups/assignments/favorites）：
 * 缺失的分组按名创建（重名追加序号），已有 id 直接复用；
 * 归属/收藏按当前存在的分组校验后合并，本地的旧数据保留。
 */
export function mergeImportedGroups(current: GroupState, incoming: GroupState): GroupState {
  let groups = current.groups
  const idMap = new Map(groups.map(group => [group.id, group]))
  let maxOrder = groups.reduce((max, group) => Math.max(max, group.order), 0)
  for (const group of incoming.groups) {
    if (idMap.has(group.id)) continue
    let name = group.name.slice(0, 12)
    let index = 2
    while (groups.some(existing => existing.name === name)) {
      name = `${group.name.slice(0, 10)}·${index}`
      index += 1
    }
    maxOrder += 1
    groups = [...groups, { id: group.id, name, order: maxOrder }]
    idMap.set(group.id, { id: group.id, name, order: maxOrder })
  }
  const assignments = { ...current.assignments }
  for (const [leafId, groupId] of Object.entries(incoming.assignments)) {
    if (idMap.has(groupId)) assignments[leafId] = groupId
  }
  const favorites = [...new Set([...current.favorites, ...incoming.favorites])]
  return { groups, assignments, favorites, collapsed: current.collapsed }
}

/** 一个分组内的插件数（含「未分组」虚拟组的插件数）。 */
export function groupCountOf(state: GroupState, groupId: string, leafIds: ReadonlyArray<string>): number {
  return leafIds.filter(leafId => state.assignments[leafId] === groupId).length
}

/** 一个插件的分组 id（未分组 = null）。 */
export function groupIdOf(state: GroupState, leafId: string): string | null {
  return state.assignments[leafId] ?? null
}
