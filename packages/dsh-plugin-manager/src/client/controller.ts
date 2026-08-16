/**
 * Framework-free controller behind the manager panel: inventory state,
 * filters, hot-toggle flow with follow-up polling, custom groups
 * (favorites / collapse / ordering), batch selection, undo, style
 * preference, export/import (groups included), and panel open/close.
 */

import type { PluginKind, PluginManagerSnapshot, PluginRow } from '../protocol.ts'
/** 面板所需的最小 API 面（宿主版与独立版各自实现）。 */
export interface PluginManagerApiLike {
  list(): Promise<PluginManagerSnapshot>
  meta(): Promise<{ patchPath: string; managedIds: string[]; selfId: string | null }>
  setEnabled(id: string, enabled: boolean): Promise<{ ok: boolean; managedIds: string[] }>
}

import { PluginManagerApi } from './api.ts'
import {
  assignPlugin as assignPluginPure,
  createGroup as createGroupPure,
  deleteGroup as deleteGroupPure,
  loadGroupState,
  mergeImportedGroups,
  moveGroup as moveGroupPure,
  parseGroupState,
  renameGroup as renameGroupPure,
  saveGroupState,
  setCollapsed as setCollapsedPure,
  toggleFavorite as toggleFavoritePure,
  type GroupState,
} from './groups.ts'
import { makeT } from './locales.ts'

/** Kind filter the toolbar offers. */
export type KindFilter = 'all' | PluginKind
/** 状态视图页签（互斥切换，不再是筛选）。 */
export type PanelView = 'all' | 'enabled' | 'disabled' | 'failed' | 'favorites'
/** 面板视觉风格。 */
export type PanelStyle = 'constructivist' | 'journal' | 'neon'

/** 全部风格（顺序即右键轮换顺序）。 */
export const PANEL_STYLES: readonly PanelStyle[] = ['constructivist', 'journal', 'neon']

/** One in-flight toggle: the row id and the state it was asked to reach. */
export interface PendingToggle {
  id: string
  target: boolean
}

/** 上一次成功切换（撤销用）。 */
export interface LastToggle {
  leafId: string
  before: boolean
}

/** Point-in-time panel state handed to subscribers. */
export interface ManagerState {
  phase: 'loading' | 'ready' | 'error'
  snapshot?: PluginManagerSnapshot
  error?: string
  panelOpen: boolean
  query: string
  kindFilter: KindFilter
  view: PanelView
  pending: PendingToggle[]
  toast?: { kind: 'info' | 'error'; message: string; action?: 'undo' }
  groupState: GroupState
  /** 框选/点选选中的 leafId（批量操作与拖拽转移用）。 */
  selection: string[]
  /** 面板风格（localStorage 持久化）。 */
  style: PanelStyle
  /** 上一次成功切换（撤销按钮的数据）。 */
  lastToggle?: LastToggle
}

/** Serialized export shape (snapshot subset + groups — versioned). */
export interface PluginManagerExport {
  kind: 'dsh-plugin-manager-snapshot'
  version: 1
  exportedAt: number
  entries: Array<{ id: string; name: string; enabled: boolean }>
  groupState?: GroupState
}

/** Resolved copy for controller-owned toasts (document language). */
const t = makeT()

/** 风格偏好键。 */
export const STYLE_STORAGE_KEY = 'dsh.pluginManager.style.v1'

const POLL_INTERVAL_MS = 3000
const POLL_MAX_MS = 60000

/** 读取风格偏好。 */
function loadStyle(): PanelStyle {
  try {
    const stored = window.localStorage.getItem(STYLE_STORAGE_KEY)
    return stored === 'journal' || stored === 'neon' ? stored : 'constructivist'
  } catch {
    return 'constructivist'
  }
}

/** Minimal store: immutable snapshots + listener set. */
export class ManagerController {
  private readonly api: PluginManagerApiLike
  private readonly listeners = new Set<() => void>()
  private state: ManagerState = {
    phase: 'loading',
    panelOpen: false,
    query: '',
    kindFilter: 'plugin',
    view: 'all',
    pending: [],
    groupState: loadGroupState(),
    selection: [],
    style: loadStyle(),
  }
  private pollTimer: ReturnType<typeof setTimeout> | undefined
  private pollStartedAt = 0
  private disposed = false

  /** @param api - 数据面实现；默认走宿主 /api 路由，独立版注入本地实现。 */
  constructor(api: PluginManagerApiLike = new PluginManagerApi()) {
    this.api = api
  }

  /**
   * Subscribe to state changes. Arrow property: passed as a bare reference
   * into useSyncExternalStore, so `this` must be lexically captured.
   */
  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }

  /** Current immutable state snapshot (arrow property — see subscribe). */
  getSnapshot = (): Readonly<ManagerState> => {
    return this.state
  }

  /** Dispose the controller (timer teardown). */
  dispose(): void {
    this.disposed = true
    if (this.pollTimer !== undefined) clearTimeout(this.pollTimer)
    this.pollTimer = undefined
    this.listeners.clear()
  }

  /** Start: read the initial inventory. */
  start(): void {
    void this.refresh()
  }

  /** Toggle the panel (sidebar entry + center column). */
  togglePanel(): void {
    this.set({ panelOpen: !this.state.panelOpen })
  }

  /** Close the panel. */
  closePanel(): void {
    if (this.state.panelOpen) this.set({ panelOpen: false })
  }

  setQuery(query: string): void { this.set({ query }) }
  setKindFilter(kindFilter: KindFilter): void { this.set({ kindFilter }) }
  setView(view: PanelView): void { this.set({ view }) }
  dismissToast(): void { this.set({ toast: undefined }) }

  /** Show a transient toast (panel-driven messages). */
  setToastNow(message: string, kind: 'info' | 'error' = 'info'): void {
    this.set({ toast: { kind, message } })
  }

  /**
   * Read the inventory from the host. Keeps the previous snapshot so a
   * failed re-read never blanks the list mid-session.
   */
  async refresh(): Promise<void> {
    if (this.disposed) return
    this.set({ phase: this.state.snapshot === undefined ? 'loading' : 'ready' })
    try {
      const snapshot = await this.api.list()
      if (this.disposed) return
      const pending = this.reconcilePending(snapshot)
      this.set({ phase: 'ready', snapshot, pending })
      this.armPoll(pending.length > 0)
    } catch (error) {
      if (this.disposed) return
      this.set({
        phase: this.state.snapshot === undefined ? 'error' : 'ready',
        error: error instanceof Error ? error.message : String(error),
      })
      this.armPoll(false)
    }
  }

  /**
   * Hot-toggle one row (recorded for undo). Disabling needs the caller to
   * have confirmed; this just applies and starts the follow-up poll.
   */
  async applyEnabled(leafId: string, enabled: boolean, options: { recordUndo?: boolean } = {}): Promise<void> {
    if (this.disposed) return
    const current = this.state.snapshot?.entries.find(row => row.leafId === leafId)
    const before = current?.enabled ?? enabled
    this.set({ pending: [...this.state.pending, { id: leafId, target: enabled }] })
    try {
      await this.api.setEnabled(leafId, enabled)
      if (this.disposed) return
      this.set({
        toast: options.recordUndo === false ? { kind: 'info', message: t('toast.applied') } : { kind: 'info', message: t('toast.applied'), action: 'undo' },
        lastToggle: { leafId, before },
      })
      this.pollStartedAt = Date.now()
      this.armPoll(true)
      void this.refresh()
    } catch (error) {
      if (this.disposed) return
      this.set({
        pending: this.state.pending.filter(item => item.id !== leafId || item.target !== enabled),
        toast: { kind: 'error', message: t('toast.failed', { error: error instanceof Error ? error.message : String(error) }) },
      })
    }
  }

  /** 撤销上一次切换。 */
  undoLastToggle(): void {
    const last = this.state.lastToggle
    if (last === undefined) return
    void this.applyEnabled(last.leafId, last.before, { recordUndo: false })
  }

  /** 托管段当前管理的条目数（全部恢复默认的确认文案用）。 */
  async apiCountManaged(): Promise<number> {
    try {
      const meta = await this.api.meta()
      return meta.managedIds.length
    } catch {
      return 0
    }
  }

  /** 全部恢复默认：把托管段管理的条目全部重新启用（即移除托管行）。 */
  async restoreAllDefaults(): Promise<number> {
    try {
      const meta = await this.api.meta()
      for (const id of meta.managedIds) {
        await this.applyEnabled(id, true, { recordUndo: false })
      }
      return meta.managedIds.length
    } catch (error) {
      this.setToastNow(error instanceof Error ? error.message : String(error), 'error')
      return 0
    }
  }

  /** 批量切换一组插件。 */
  async bulkSetEnabled(ids: ReadonlyArray<string>, enabled: boolean): Promise<void> {
    for (const id of ids) await this.applyEnabled(id, enabled, { recordUndo: false })
  }

  // ---------------------------------------------------------------- groups

  createGroup(name: string): void { this.applyGroups(createGroupPure(this.state.groupState, name)) }
  renameGroup(groupId: string, name: string): void { this.applyGroups(renameGroupPure(this.state.groupState, groupId, name)) }

  /** 删除分组：组内插件回到未分组。 */
  deleteGroup(groupId: string): void {
    const before = this.state.groupState
    const count = Object.values(before.assignments).filter(id => id === groupId).length
    this.applyGroups(deleteGroupPure(before, groupId))
    this.setToastNow(t('toast.groupDeleted', { count }))
  }

  /** 把插件移动到分组（null = 未分组）。 */
  assignPlugin(leafId: string, groupId: string | null): void { this.applyGroups(assignPluginPure(this.state.groupState, leafId, groupId)) }

  /** 批量移动。 */
  assignMany(ids: ReadonlyArray<string>, groupId: string | null): void {
    let next = this.state.groupState
    for (const id of ids) next = assignPluginPure(next, id, groupId)
    this.applyGroups(next)
  }

  /** 切换收藏。 */
  toggleFavorite(leafId: string): void { this.applyGroups(toggleFavoritePure(this.state.groupState, leafId)) }

  /** 批量收藏。 */
  favoriteMany(ids: ReadonlyArray<string>): void {
    let next = this.state.groupState
    for (const id of ids) next = toggleFavoritePure(next, id)
    this.applyGroups(next)
  }

  /** 分组折叠/展开。 */
  setCollapsed(groupId: string, collapsed: boolean): void { this.applyGroups(setCollapsedPure(this.state.groupState, groupId, collapsed)) }

  /** 分组上移/下移。 */
  moveGroupUp(groupId: string): void { this.applyGroups(moveGroupPure(this.state.groupState, groupId, -1)) }
  moveGroupDown(groupId: string): void { this.applyGroups(moveGroupPure(this.state.groupState, groupId, 1)) }

  /** 导入的分组数据合并进本地。 */
  mergeImportedGroupState(incoming: GroupState): void {
    this.applyGroups(mergeImportedGroups(this.state.groupState, incoming))
  }

  private applyGroups(next: GroupState): void {
    this.set({ groupState: next })
    saveGroupState(next)
  }

  // ------------------------------------------------------------- selection

  /** 设置选择集：replace 覆盖，union 累加（框选在已选项上继续圈）。 */
  setSelection(ids: ReadonlyArray<string>, mode: 'replace' | 'union' = 'replace'): void {
    const next = mode === 'union' ? [...new Set([...this.state.selection, ...ids])] : [...ids]
    this.set({ selection: next })
  }

  clearSelection(): void { this.set({ selection: [] }) }

  selectAll(ids: ReadonlyArray<string>): void { this.set({ selection: [...ids] }) }

  // ---------------------------------------------------------------- style

  setStyle(style: PanelStyle): void {
    this.set({ style })
    try { window.localStorage.setItem(STYLE_STORAGE_KEY, style) } catch {}
  }

  /** 轮换到下一个风格（右键快捷切换）。@returns 新风格。 */
  cycleStyle(): PanelStyle {
    const index = PANEL_STYLES.indexOf(this.state.style)
    const next = PANEL_STYLES[(index + 1) % PANEL_STYLES.length]
    this.setStyle(next)
    return next
  }

  // -------------------------------------------------------------- export

  /** Serialize the current inventory + groups as an importable snapshot. */
  exportSnapshot(): PluginManagerExport {
    return {
      kind: 'dsh-plugin-manager-snapshot',
      version: 1,
      exportedAt: Date.now(),
      entries: (this.state.snapshot?.entries ?? []).map(row => ({
        id: row.leafId,
        name: row.name,
        enabled: row.enabled,
      })),
      groupState: this.state.groupState,
    }
  }

  /**
   * Apply an imported snapshot: toggle rows whose stored state differs
   * (guarded rows are skipped) and merge groups/favorites.
   * @returns the number of toggles applied.
   */
  async importSnapshot(data: unknown): Promise<number> {
    const parsed = parseExport(data)
    if (parsed === undefined) throw new Error(t('import.invalid'))
    if (parsed.groupState !== undefined) this.mergeImportedGroupState(parsed.groupState)
    const live = new Map((this.state.snapshot?.entries ?? []).map(row => [row.leafId, row]))
    const todo = parsed.entries.filter(item => {
      const row = live.get(item.id)
      return row !== undefined && row.guard === undefined && row.enabled !== item.enabled
    })
    let applied = 0
    for (const item of todo) {
      try {
        await this.applyEnabled(item.id, item.enabled, { recordUndo: false })
        applied += 1
      } catch {
        // The host refused (guard race); continue with the rest.
      }
    }
    return applied
  }

  /**
   * Rows matching the current view + kind filter + query, in display order.
   * 第三方插件排在组内前面（第三方地位优先）。
   */
  filteredRows(): PluginRow[] {
    const { snapshot, query, kindFilter, view, groupState } = this.state
    if (snapshot === undefined) return []
    const normalized = query.trim().toLocaleLowerCase()
    const favorites = new Set(groupState.favorites)
    const rows = snapshot.entries.filter(row => {
      if (view === 'favorites' && !favorites.has(row.leafId)) return false
      if (view === 'enabled' && !row.enabled) return false
      if (view === 'disabled' && row.enabled) return false
      if (view === 'failed' && row.fiberPhase !== 'failed') return false
      if (kindFilter !== 'all' && row.kind !== kindFilter) return false
      if (normalized.length === 0) return true
      return [row.name, row.shortName, row.id, row.bundle].some(value => value.toLocaleLowerCase().includes(normalized))
    })
    return rows.sort((a, b) => (a.kind === b.kind ? 0 : a.kind === 'plugin' ? -1 : 1))
  }
  private set(patch: Partial<ManagerState>): void {
    this.state = { ...this.state, ...patch }
    for (const listener of this.listeners) {
      try { listener() } catch (error) { console.error('[dsh-plugin-manager] listener failed:', error) }
    }
  }

  private reconcilePending(snapshot: PluginManagerSnapshot): PendingToggle[] {
    const byId = new Map(snapshot.entries.map(row => [row.leafId, row]))
    return this.state.pending.filter(item => {
      const row = byId.get(item.id)
      return row === undefined || row.enabled !== item.target
    })
  }

  private armPoll(active: boolean): void {
    if (this.pollTimer !== undefined) {
      clearTimeout(this.pollTimer)
      this.pollTimer = undefined
    }
    if (!active || this.disposed || this.state.pending.length === 0) return
    if (Date.now() - this.pollStartedAt > POLL_MAX_MS) return
    this.pollTimer = setTimeout(() => {
      this.pollTimer = undefined
      void this.refresh()
    }, POLL_INTERVAL_MS)
  }
}

/** Validate an imported JSON value as a plugin-manager export. */
export function parseExport(data: unknown): PluginManagerExport | undefined {
  if (typeof data !== 'object' || data === null) return undefined
  const record = data as Record<string, unknown>
  if (record.kind !== 'dsh-plugin-manager-snapshot') return undefined
  if (!Array.isArray(record.entries)) return undefined
  const entries: PluginManagerExport['entries'] = []
  for (const item of record.entries) {
    if (typeof item !== 'object' || item === null) return undefined
    const row = item as Record<string, unknown>
    if (typeof row.id !== 'string' || typeof row.name !== 'string' || typeof row.enabled !== 'boolean') return undefined
    entries.push({ id: row.id, name: row.name, enabled: row.enabled })
  }
  return {
    kind: 'dsh-plugin-manager-snapshot',
    version: 1,
    exportedAt: 0,
    entries,
    ...(record.groupState === undefined ? {} : { groupState: parseGroupState(record.groupState) }),
  }
}
