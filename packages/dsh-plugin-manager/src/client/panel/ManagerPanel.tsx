/**
 * 插件管理面板 v4：
 * - 顶部状态按钮（已启用/已禁用/收藏/异常）+ 来源芯片 + 分组芯片（点分组只看该组）
 * - 长按左键框选（空白处拖出矩形，实时圈选）
 * - 拖动（单个或框选多个）插件到分组芯片 = 移动到该分组（全部/第三方/内置不可投放）
 * - 批量操作条 / 右键菜单 / 三种风格 / 撤销 toast。
 */

import { useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import type { PluginRow } from '../../protocol.ts'
import {
  parseExport,
  type KindFilter,
  type ManagerController,
  type PanelStyle,
} from '../controller.ts'
import { describePlugin } from '../descriptions.ts'
import type { PluginGroup } from '../groups.ts'
import { makeT, type PluginManagerKey } from '../locales.ts'
import { boxesIntersect, dragPayload, parseDragPayload, rowsInBox, type BoxRect } from './box-select.ts'
import { ContextMenu, MovePickerDialog, PromptDialog, type MenuItem } from './overlays.tsx'
import css from './manager.module.css'

/** 拖拽数据 MIME 类型。 */
export const DRAG_MIME = 'application/x-dsh-pm-leaf'

/** 框选激活阈值：按住不动 300ms 或移动超过 8px。 */
const BOX_HOLD_MS = 300
const BOX_MOVE_PX = 8

type Dialog =
  | { kind: 'confirm'; title: string; message: string; okLabel: string; onOk: () => void }
  | { kind: 'prompt'; title: string; initial: string; onConfirm: (value: string) => void }
  | { kind: 'move'; leafIds: string[]; names: string[] }

interface MenuState { x: number; y: number; items: MenuItem[] }

function phaseKey(phase: PluginRow['fiberPhase']): PluginManagerKey {
  return (phase === null ? 'row.phase.unobserved' : `row.phase.${phase}`) as PluginManagerKey
}

async function copyText(value: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(value)
    return true
  } catch {
    try {
      const area = document.createElement('textarea')
      area.value = value
      area.style.position = 'fixed'
      area.style.opacity = '0'
      document.body.appendChild(area)
      area.select()
      const ok = document.execCommand('copy')
      area.remove()
      return ok
    } catch {
      return false
    }
  }
}

/** 单行插件卡。 */
interface PluginRowCardProps {
  row: PluginRow
  index: number
  pending: boolean
  open: boolean
  favorite: boolean
  selected: boolean
  dragging: boolean
  onToggleOpen: () => void
  onToggle: () => void
  onToggleFavorite: () => void
  onContextMenu: (event: React.MouseEvent) => void
  onDragStart: (event: React.DragEvent) => void
  onDragEnd: () => void
  t: ReturnType<typeof makeT>
}

function PluginRowCard(props: PluginRowCardProps): ReactNode {
  const { row, index, pending, open, favorite, t } = props
  const guarded = row.guard !== undefined
  const toggleLabel = row.enabled ? t('toggle.off') : t('toggle.on')
  const detailId = `pm-details-${encodeURIComponent(row.leafId)}`
  return (
    <li
      className={css.row}
      data-plugin-row={row.leafId}
      data-open={open ? 'true' : undefined}
      data-kind={row.kind}
      data-guarded={guarded ? 'true' : undefined}
      data-selected={props.selected ? 'true' : undefined}
      data-dragging={props.dragging ? 'true' : undefined}
      draggable={!guarded}
      onDragStart={props.onDragStart}
      onDragEnd={props.onDragEnd}
      onContextMenu={props.onContextMenu}
    >
      <span className={css.rowIndex} aria-hidden="true">{String(index + 1).padStart(2, '0')}</span>
      <button
        type="button"
        className={css.rowMain}
        aria-expanded={open}
        aria-controls={detailId}
        onClick={props.onToggleOpen}
      >
        <span className={css.rowText}>
          <span className={css.rowNameLine}>
            <span className={css.rowName} title={row.name} data-failed={row.fiberPhase === 'failed' ? 'true' : undefined}>{row.shortName}</span>
            <span className={css.kindTag} data-kind={row.kind}>
              {row.kind === 'builtin' ? t('row.builtinTag') : t('row.pluginTag')}
            </span>
            {row.managed ? <span className={css.managedTag}>{t('row.managedTag')}</span> : null}
          </span>
          <span className={css.rowDescription} title={row.name}>{describePlugin(row.name, row.shortName)}</span>
        </span>
      </button>
      <span className={css.rowTrailing}>
        {row.fiberPhase === 'failed' ? <span className={css.failMark} title={t(phaseKey(row.fiberPhase))}>⚠</span> : null}
        {pending ? <span className={css.unsaved}>{t('row.unsaved')}</span> : null}
        <button
          type="button"
          role="switch"
          className={css.switch}
          data-on={row.enabled ? 'true' : 'false'}
          aria-checked={row.enabled}
          aria-label={`${toggleLabel}: ${row.shortName}`}
          title={guarded ? t(`row.guard.${row.guard}` as PluginManagerKey) : toggleLabel}
          disabled={guarded || pending}
          onClick={(event) => { event.stopPropagation(); props.onToggle() }}
        >
          <span className={css.switchKnob} aria-hidden="true" />
        </button>
        <button
          type="button"
          className={css.favButton}
          data-on={favorite ? 'true' : undefined}
          title={favorite ? t('row.favoriteRemove') : t('row.favoriteAdd')}
          aria-label={favorite ? t('row.favoriteRemove') : t('row.favoriteAdd')}
          onClick={(event) => { event.stopPropagation(); props.onToggleFavorite() }}
        >
          ★
        </button>
        {guarded ? null : <span className={css.dragGrip} title={t('row.dragMe')} aria-hidden="true">⋮⋮</span>}
      </span>
      {open ? (
        <div className={css.rowDetails} id={detailId}>
          <dl className={css.rowDl}>
            <div><dt>{t('row.description')}</dt><dd>{describePlugin(row.name, row.shortName)}</dd></div>
            <div><dt>{t('row.module')}</dt><dd><code>{row.name}</code></dd></div>
            <div><dt>{t('row.loaderId')}</dt><dd><code>{row.leafId}</code></dd></div>
            <div><dt>{t('row.status')}</dt><dd>{t(phaseKey(row.fiberPhase))}</dd></div>
          </dl>
          {row.managed ? <p className={css.rowNote}>{t('row.managed')}</p> : null}
          {guarded ? <p className={css.rowNoteDim}>{t(`row.guard.${row.guard}` as PluginManagerKey)}</p> : null}
        </div>
      ) : null}
    </li>
  )
}

/** 面板根组件。 */
export function ManagerPanel({ controller, onClose }: { controller: ManagerController; onClose?: () => void }): ReactNode {
  const state = useSyncExternalStore(controller.subscribe, controller.getSnapshot)
  const t = makeT()
  const [expanded, setExpanded] = useState<string | null>(null)
  const [menu, setMenu] = useState<MenuState | null>(null)
  const [dialog, setDialog] = useState<Dialog | null>(null)
  const [draggingLeaf, setDraggingLeaf] = useState<string | null>(null)
  const [box, setBox] = useState<BoxRect | null>(null)
  const [selectedGroup, setSelectedGroup] = useState<string | null>(null)
  const [dropTarget, setDropTarget] = useState<string | null>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const pointerRef = useRef<{ x0: number; y0: number; additive: boolean; boxMode: boolean } | null>(null)
  const holdTimer = useRef<number | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)

  const rows = controller.filteredRows()
  const pendingIds = new Set(state.pending.map(item => item.id))
  const total = state.snapshot?.entries ?? []
  const groups = state.groupState.groups
  const favoritesSet = new Set(state.groupState.favorites)
  const selectionSet = new Set(state.selection)
  const groupIdOf = (leafId: string): string | null => state.groupState.assignments[leafId] ?? null
  const orderedGroups: PluginGroup[] = [...groups].sort((a, b) => a.order - b.order)

  // 当前分组视图：选中分组芯片时只看该组插件。
  const visibleRows = selectedGroup === null ? rows : rows.filter(row => groupIdOf(row.leafId) === selectedGroup)
  const selectedGroupName = selectedGroup !== null ? (groups.find(g => g.id === selectedGroup)?.name ?? '') : ''

  const kindChips: Array<{ value: KindFilter; label: string }> = [
    { value: 'plugin', label: t('panel.filterPlugin') },
    { value: 'all', label: t('panel.filterAll') },
    { value: 'builtin', label: t('panel.filterBuiltin') },
  ]

  const openMenu = (event: React.MouseEvent, items: MenuItem[]): void => {
    setMenu({ x: event.clientX, y: event.clientY, items })
  }

  // ------------------------------------------------------------ 行菜单
  const rowMenu = (row: PluginRow): MenuItem[] => {
    const currentGroup = groupIdOf(row.leafId)
    const items: MenuItem[] = []
    if (row.guard === undefined) {
      items.push({
        id: 'toggle',
        label: row.enabled ? t('menu.toggleDisable') : t('menu.toggleEnable'),
        danger: row.enabled && row.kind === 'builtin',
        onSelect: () => { requestToggle(row) },
      })
    }
    items.push(
      { id: 'favorite', label: favoritesSet.has(row.leafId) ? t('row.favoriteRemove') : t('row.favoriteAdd'), onSelect: () => { controller.toggleFavorite(row.leafId) } },
      { id: 'move', label: t('menu.moveTo'), onSelect: () => { setDialog({ kind: 'move', leafIds: [row.leafId], names: [row.shortName] }) } },
    )
    if (currentGroup !== null) {
      items.push({ id: 'unassign', label: t('menu.removeFromGroup'), onSelect: () => { controller.assignPlugin(row.leafId, null) } })
    }
    items.push(
      { id: 'copy-module', label: t('menu.copyModule'), onSelect: () => { void copyText(row.name).then(ok => { if (ok) controller.setToastNow(t('toast.copied', { value: row.name })) }) } },
      { id: 'copy-id', label: t('menu.copyLoaderId'), onSelect: () => { void copyText(row.leafId).then(ok => { if (ok) controller.setToastNow(t('toast.copied', { value: row.leafId })) }) } },
      { id: 'details', label: t('menu.toggleDetails'), onSelect: () => { setExpanded(current => current === row.leafId ? null : row.leafId) } },
    )
    return items
  }

  // ------------------------------------------------------------ 分组芯片菜单
  const groupMenu = (groupId: string): MenuItem[] => {
    const groupRows = rows.filter(row => row.guard === undefined && groupIdOf(row.leafId) === groupId)
    const items: MenuItem[] = []
    if (groupRows.length > 0) {
      items.push(
        { id: 'enable-all', label: t('menu.groupEnableAll'), onSelect: () => { void controller.bulkSetEnabled(groupRows.map(row => row.leafId), true) } },
        { id: 'disable-all', label: t('menu.groupDisableAll'), danger: true, onSelect: () => {
          bulkDisable(groupRows.map(row => row.leafId), groups.find(g => g.id === groupId)?.name ?? '')
        } },
      )
    }
    items.push(
      { id: 'rename', label: t('menu.groupRename'), onSelect: () => {
        setDialog({ kind: 'prompt', title: t('dialog.renameTitle'), initial: groups.find(g => g.id === groupId)?.name ?? '', onConfirm: value => { controller.renameGroup(groupId, value) } })
      } },
      { id: 'delete', label: t('menu.groupDelete'), danger: true, onSelect: () => { confirmDeleteGroup(groupId) } },
      { id: 'up', label: t('group.moveUp'), onSelect: () => { controller.moveGroupUp(groupId) } },
      { id: 'down', label: t('group.moveDown'), onSelect: () => { controller.moveGroupDown(groupId) } },
    )
    return items
  }

  const confirmDeleteGroup = (groupId: string): void => {
    const group = groups.find(g => g.id === groupId)
    const count = rows.filter(row => groupIdOf(row.leafId) === groupId).length
    setDialog({
      kind: 'confirm',
      title: t('menu.groupDelete'),
      message: t('confirm.deleteGroup', { name: group?.name ?? '', count }),
      okLabel: t('confirm.okGeneric'),
      onOk: () => { controller.deleteGroup(groupId) },
    })
  }

  const openGroupPrompt = (initial: string): void => {
    setDialog({ kind: 'prompt', title: t('dialog.newGroupTitle'), initial, onConfirm: value => { controller.createGroup(value) } })
  }

  const requestToggle = (row: PluginRow): void => {
    if (row.enabled) {
      if (row.kind === 'builtin') {
        setDialog({
          kind: 'confirm',
          title: t('confirm.builtinTitle'),
          message: t('confirm.builtinMessage', { name: row.shortName }),
          okLabel: t('confirm.ok'),
          onOk: () => { void controller.applyEnabled(row.leafId, false) },
        })
      } else {
        void controller.applyEnabled(row.leafId, false)
      }
    } else {
      void controller.applyEnabled(row.leafId, true)
    }
  }

  const bulkDisable = (ids: ReadonlyArray<string>, groupName?: string): void => {
    const hasBuiltin = ids.some(id => rows.find(row => row.leafId === id)?.kind === 'builtin')
    if (!hasBuiltin) {
      void controller.bulkSetEnabled(ids, false)
      return
    }
    setDialog({
      kind: 'confirm',
      title: t('confirm.builtinTitle'),
      message: groupName !== undefined
        ? t('confirm.bulkDisable', { name: groupName, count: ids.length })
        : t('confirm.batchDisableBuiltin', { count: ids.length }),
      okLabel: t('confirm.okGeneric'),
      onOk: () => { void controller.bulkSetEnabled(ids, false) },
    })
  }

  const runImport = async (text: string): Promise<void> => {
    try {
      const data: unknown = JSON.parse(text)
      if (parseExport(data) === undefined) throw new Error(t('import.invalid'))
      setDialog(null)
      const applied = await controller.importSnapshot(data)
      if (applied === 0) controller.setToastNow(t('import.none'))
    } catch (error) {
      setDialog(null)
      controller.setToastNow(error instanceof Error ? error.message : String(error), 'error')
    }
  }

  const pickImportFile = (file: File | undefined): void => {
    if (file === undefined) return
    void file.text().then(text => {
      setDialog({ kind: 'confirm', title: t('import.title'), message: t('import.prompt'), okLabel: t('import.title'), onOk: () => { void runImport(text) } })
    })
  }

  // ------------------------------------------------------------ 拖拽
  const onDragStart = (event: React.DragEvent, row: PluginRow): void => {
    event.stopPropagation()
    // 拖动已选中的任意一行 = 携带整个选择集；否则只带自身。
    const selectable = new Set(rows.filter(item => item.guard === undefined).map(item => item.leafId))
    const ids = (selectionSet.has(row.leafId) && state.selection.length > 0 ? state.selection : [row.leafId]).filter(id => selectable.has(id))
    event.dataTransfer.setData(DRAG_MIME, dragPayload(ids))
    event.dataTransfer.setData('text/plain', ids.join(','))
    event.dataTransfer.effectAllowed = 'move'
    setDraggingLeaf(row.leafId)
  }
  const onDragEnd = (): void => { setDraggingLeaf(null); setDropTarget(null) }
  const onDropOnGroupChip = (groupId: string): void => {
    setDropTarget(null)
    if (draggingLeaf === null) return
    controller.assignMany(selectionSet.has(draggingLeaf) && state.selection.length > 0 ? state.selection : [draggingLeaf], groupId)
    setDraggingLeaf(null)
  }

  // ------------------------------------------------------------ 框选
  const collectRowsInBox = (box: BoxRect): string[] => {
    const element = scrollRef.current
    if (element === null) return []
    const rowRects: Array<{ id: string; rect: BoxRect }> = []
    for (const node of element.querySelectorAll("[data-plugin-row]:not([data-guarded='true'])")) {
      const el = node as HTMLElement
      const rect = el.getBoundingClientRect()
      rowRects.push({ id: el.dataset.pluginRow ?? '', rect: { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom } })
    }
    return rowsInBox(rowRects, box)
  }

  const onPointerDown = (event: React.PointerEvent): void => {
    if (event.button !== 0) return
    const target = event.target as HTMLElement
    if (target.closest('button, input, [role="switch"], a') !== null) return
    const additive = target.closest('[data-plugin-row]') !== null
    pointerRef.current = { x0: event.clientX, y0: event.clientY, additive, boxMode: false }
    if (holdTimer.current !== null) window.clearTimeout(holdTimer.current)
    holdTimer.current = window.setTimeout(() => {
      // 长按即激活框选
      if (pointerRef.current !== null && !pointerRef.current.boxMode) {
        pointerRef.current.boxMode = true
        if (scrollRef.current !== null) scrollRef.current.setPointerCapture(event.pointerId)
      }
    }, BOX_HOLD_MS)
  }

  const onPointerMove = (event: React.PointerEvent): void => {
    const pointer = pointerRef.current
    if (pointer === null) return
    if (!pointer.boxMode) {
      const distance = Math.hypot(event.clientX - pointer.x0, event.clientY - pointer.y0)
      if (distance <= BOX_MOVE_PX) return
      pointer.boxMode = true
      if (holdTimer.current !== null) { window.clearTimeout(holdTimer.current); holdTimer.current = null }
      if (scrollRef.current !== null) scrollRef.current.setPointerCapture(event.pointerId)
    }
    const x0 = Math.min(pointer.x0, event.clientX)
    const x1 = Math.max(pointer.x0, event.clientX)
    const y0 = Math.min(pointer.y0, event.clientY)
    const y1 = Math.max(pointer.y0, event.clientY)
    const viewBox = { left: x0, top: y0, right: x1, bottom: y1 }
    const element = scrollRef.current
    if (element !== null) {
      const scrollRect = element.getBoundingClientRect()
      setBox({
        left: viewBox.left - scrollRect.left,
        top: viewBox.top - scrollRect.top,
        right: viewBox.right - scrollRect.left,
        bottom: viewBox.bottom - scrollRect.top,
      })
    }
    controller.setSelection(collectRowsInBox(viewBox), pointer.additive ? 'union' : 'replace')
  }

  const onPointerUp = (event: React.PointerEvent): void => {
    if (holdTimer.current !== null) { window.clearTimeout(holdTimer.current); holdTimer.current = null }
    const pointer = pointerRef.current
    pointerRef.current = null
    if (pointer !== null && pointer.boxMode) setBox(null)
    else if (pointer !== null && !pointer.additive && state.selection.length > 0) controller.clearSelection()
    if (scrollRef.current !== null && scrollRef.current.hasPointerCapture(event.pointerId)) {
      scrollRef.current.releasePointerCapture(event.pointerId)
    }
  }

  // ------------------------------------------------------------ 其他
  const styleLabel: Record<PanelStyle, string> = {
    constructivist: t('panel.style.constructivist'),
    journal: t('panel.style.journal'),
    neon: t('panel.style.neon'),
  }
  const styleMenu = (): MenuItem[] => [
    { id: 'constructivist', label: t('panel.style.constructivist'), onSelect: () => { controller.setStyle('constructivist') } },
    { id: 'journal', label: t('panel.style.journal'), onSelect: () => { controller.setStyle('journal') } },
    { id: 'neon', label: t('panel.style.neon'), onSelect: () => { controller.setStyle('neon') } },
  ]

  const foldAll = (fold: boolean): void => { for (const group of orderedGroups) controller.setCollapsed(group.id, fold) }
  const restoreAll = (): void => {
    void controller.restoreAllDefaults().then(count => {
      controller.setToastNow(count > 0 ? t('restore.done', { count }) : t('restore.empty'))
    })
  }
  const toolbarMenu = (): MenuItem[] => [
    { id: 'refresh', label: t('panel.refresh'), onSelect: () => { void controller.refresh() } },
    { id: 'export', label: t('panel.export'), onSelect: () => {
      const blob = new Blob([JSON.stringify(controller.exportSnapshot(), null, 2)], { type: 'application/json' })
      const url = URL.createObjectURL(blob)
      const anchor = document.createElement('a')
      anchor.href = url
      anchor.download = 'dsh-plugin-manager-export.json'
      anchor.click()
      URL.revokeObjectURL(url)
    } },
    { id: 'import', label: t('panel.import'), onSelect: () => { fileRef.current?.click() } },
    { id: 'restore', label: t('menu.restoreAll'), danger: true, onSelect: () => {
      void controller.apiCountManaged().then(count => {
        setDialog({ kind: 'confirm', title: t('restore.title'), message: t('restore.message', { count }), okLabel: t('confirm.okGeneric'), onOk: restoreAll })
      })
    } },
    { id: 'fold-all', label: t('group.foldAll'), onSelect: () => { foldAll(true) } },
    { id: 'unfold-all', label: t('group.unfoldAll'), onSelect: () => { foldAll(false) } },
    { id: 'select-plugin', label: t('panel.batchSelectPlugin'), onSelect: () => { controller.selectAll(rows.filter(row => row.guard === undefined && row.kind === 'plugin').map(row => row.leafId)) } },
    { id: 'select-builtin', label: t('panel.batchSelectBuiltin'), onSelect: () => { controller.selectAll(rows.filter(row => row.guard === undefined && row.kind === 'builtin').map(row => row.leafId)) } },
    { id: 'select-all', label: t('panel.batchSelectAll'), onSelect: () => { controller.selectAll(rows.filter(row => row.guard === undefined).map(row => row.leafId)) } },
  ]

  const disabledCount = total.filter(row => !row.enabled).length
  const enabledCount = total.filter(row => row.enabled).length
  const failedCount = total.filter(row => row.fiberPhase === 'failed').length
  const favoriteCount = state.groupState.favorites.filter(id => total.some(row => row.leafId === id)).length

  const invertSelection = (): void => {
    const next = rows.filter(row => row.guard === undefined && !selectionSet.has(row.leafId)).map(row => row.leafId)
    controller.selectAll(next)
  }

  return (
    <div
      className={css.panel}
      data-style={state.style}
      onContextMenu={(event) => {
        const target = event.target as HTMLElement
        if (target.closest('[data-plugin-row]') !== null || target.closest('[data-group-chip]') !== null) return
        event.preventDefault()
        openMenu(event, [
          { id: 'new', label: t('menu.groupNew'), onSelect: () => { openGroupPrompt('') } },
          { id: 'select-all', label: t('panel.batchSelectAll'), onSelect: () => { controller.selectAll(rows.filter(row => row.guard === undefined).map(row => row.leafId)) } },
          { id: 'clear', label: t('batch.clear'), onSelect: () => { controller.clearSelection() } },
        ])
      }}
    >
      {/* ---------- 报头 ---------- */}
      <header className={css.masthead}>
        <div className={css.mastheadStripe} aria-hidden="true" />
        <div className={css.mastheadRow}>
          <h2 className={css.panelTitle} onClick={() => { controller.setView('all'); setSelectedGroup(null) }} title={t('panel.filterAll')}>{t('panel.title')}</h2>
          <div className={css.compactStats} role="group" aria-label="status view">
            <button type="button" className={css.miniStat} data-accent="green" data-active={state.view === 'enabled' ? 'true' : undefined} onClick={() => { controller.setView(state.view === 'enabled' ? 'all' : 'enabled') }}>{t('panel.filterEnabled')}<b>{enabledCount}</b></button>
            <button type="button" className={css.miniStat} data-accent="dark" data-active={state.view === 'disabled' ? 'true' : undefined} onClick={() => { controller.setView(state.view === 'disabled' ? 'all' : 'disabled') }}>{t('panel.filterDisabled')}<b>{disabledCount}</b></button>
            <button type="button" className={css.miniStat} data-accent="yellow" data-active={state.view === 'favorites' ? 'true' : undefined} onClick={() => { controller.setView(state.view === 'favorites' ? 'all' : 'favorites') }}>{t('panel.favorites')}<b>{favoriteCount}</b></button>
            <button type="button" className={css.miniStat} data-accent="red" data-active={state.view === 'failed' ? 'true' : undefined} onClick={() => { controller.setView(state.view === 'failed' ? 'all' : 'failed') }}>{t('panel.filterFailed')}<b>{failedCount}</b></button>
          </div>
          <div className={css.panelActions}>
            <button type="button" className={css.styleButton} title={t('panel.styleHint')} onClick={(event) => { openMenu(event, styleMenu()) }} onContextMenu={(event) => { event.preventDefault(); event.stopPropagation(); const next = controller.cycleStyle(); controller.setToastNow(`${t('panel.styleTitle')}：${styleLabel[next]}`) }}>{styleLabel[state.style]}</button>
            <button type="button" className={css.overflowButton} title={t('group.menuButton')} onClick={(event) => { openMenu(event, toolbarMenu()) }}>···</button>
            {onClose !== undefined ? <button type="button" className={css.closeButton} onClick={onClose}>{t('panel.close')}</button> : null}
            <input ref={fileRef} type="file" accept="application/json,.json" className={css.hiddenFile} onChange={(event) => { pickImportFile(event.currentTarget.files?.[0]); event.currentTarget.value = '' }} />
          </div>
        </div>
      </header>

      {/* ---------- 工具栏：来源 + 分组按钮 + 搜索 ---------- */}
      <div className={css.toolbar}>
        <div className={css.chips} role="group" aria-label="kind filter">
          {kindChips.map(chip => (
            <button key={chip.value} type="button" className={css.chip} data-prominent={chip.value === 'plugin' ? 'true' : undefined} data-active={state.kindFilter === chip.value ? 'true' : undefined} onClick={() => { controller.setKindFilter(chip.value); setSelectedGroup(null) }}>{chip.label}</button>
          ))}
        </div>
        <span className={css.chipDivider} aria-hidden="true" />
        <div className={css.groupChips} role="group" aria-label={t('panel.groupLabel')}>
          {orderedGroups.map(group => (
            <button
              key={group.id}
              type="button"
              className={css.groupChip}
              data-group-chip={group.id}
              data-active={selectedGroup === group.id ? 'true' : undefined}
              data-drop={dropTarget === group.id ? 'true' : undefined}
              title={`${group.name} · ${t('panel.dragHint')}`}
              onClick={() => {
                if (selectedGroup === group.id) setSelectedGroup(null)
                else {
                  setSelectedGroup(group.id)
                  if (state.kindFilter !== 'all') controller.setKindFilter('all')
                }
              }}
              onContextMenu={(event) => { event.preventDefault(); event.stopPropagation(); openMenu(event, groupMenu(group.id)) }}
              onDragOver={(event) => {
                if (!event.dataTransfer.types.includes(DRAG_MIME)) return
                event.preventDefault()
                event.dataTransfer.dropEffect = 'move'
                if (dropTarget !== group.id) setDropTarget(group.id)
              }}
              onDragLeave={() => { setDropTarget(current => current === group.id ? null : current) }}
              onDrop={(event) => {
                const ids = parseDragPayload(event.dataTransfer.getData(DRAG_MIME))
                if (ids.length === 0) return
                event.preventDefault()
                controller.assignMany(ids, group.id)
                controller.setToastNow(t('toast.movedToGroup', { count: ids.length, name: group.name }))
                setDraggingLeaf(null)
                setDropTarget(null)
              }}
            >
              {group.name}<b className={css.groupChipCount}>{String(rows.filter(row => groupIdOf(row.leafId) === group.id).length)}</b>
            </button>
          ))}
          <button type="button" className={css.groupChipAdd} title={t('panel.newGroup')} onClick={() => { openGroupPrompt('') }}>＋</button>
        </div>
        <input type="search" className={css.search} placeholder={t('panel.search')} aria-label={t('panel.search')} value={state.query} onChange={(event) => { controller.setQuery(event.currentTarget.value) }} />
      </div>

      {/* ---------- 清单（框选区） ---------- */}
      <div
        ref={scrollRef}
        className={css.scrollArea}
        data-boxing={box !== null ? 'true' : undefined}
        aria-busy={state.phase === 'loading'}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
      >
        {state.phase === 'ready' ? (
          <div className={css.viewCaption}>
            {[
              state.kindFilter === 'plugin' ? t('panel.filterPlugin') : state.kindFilter === 'builtin' ? t('panel.filterBuiltin') : null,
              state.view === 'enabled' ? t('panel.filterEnabled') : state.view === 'disabled' ? t('panel.filterDisabled') : state.view === 'failed' ? t('panel.filterFailed') : state.view === 'favorites' ? t('panel.favorites') : null,
              selectedGroup !== null ? selectedGroupName : null,
              String(visibleRows.length),
            ].filter((item): item is string => item !== null).join(' · ')}
          </div>
        ) : null}
        {state.phase === 'loading' && state.snapshot === undefined ? <p className={css.statusLine}>{t('panel.loading')}</p> : null}
        {state.phase === 'error' ? (
          <div className={css.failure}>
            <p role="alert">{t('panel.error')}{state.error !== undefined ? `：${state.error}` : ''}</p>
            <button type="button" onClick={() => { void controller.refresh() }}>{t('panel.retry')}</button>
          </div>
        ) : null}
        {state.phase === 'ready' && visibleRows.length === 0 ? (
          <p className={css.statusLine}>{selectedGroup !== null ? t('panel.groupEmpty') : t('panel.empty')}</p>
        ) : null}
        {visibleRows.length > 0 ? (
          <ul className={css.rows}>
            {visibleRows.map((row, index) => (
              <PluginRowCard
                key={row.leafId}
                row={row}
                index={index}
                pending={pendingIds.has(row.leafId)}
                open={expanded === row.leafId}
                favorite={favoritesSet.has(row.leafId)}
                selected={selectionSet.has(row.leafId)}
                dragging={draggingLeaf === row.leafId}
                onToggleOpen={() => { if (state.selection.length > 0) controller.clearSelection(); setExpanded(expanded === row.leafId ? null : row.leafId) }}
                onToggle={() => { requestToggle(row) }}
                onToggleFavorite={() => { controller.toggleFavorite(row.leafId) }}
                onContextMenu={(event) => { event.preventDefault(); event.stopPropagation(); openMenu(event, rowMenu(row)) }}
                onDragStart={(event) => { onDragStart(event, row) }}
                onDragEnd={onDragEnd}
                t={t}
              />
            ))}
          </ul>
        ) : null}
        {box !== null ? (
          <div
            className={css.boxRect}
            style={{ left: box.left, top: box.top, width: Math.max(0, box.right - box.left), height: Math.max(0, box.bottom - box.top) }}
            aria-hidden="true"
          />
        ) : null}
      </div>

      {/* ---------- 批量操作条 ---------- */}
      {state.selection.length > 0 ? (
        <div className={css.batchBar}>
          <b>{t('batch.bar', { count: state.selection.length })}</b>
          <button type="button" className={css.batchButton} onClick={() => { void controller.bulkSetEnabled(state.selection, true) }}>{t('batch.enable')}</button>
          <button type="button" className={css.batchButton} data-danger="true" onClick={() => { bulkDisable(state.selection) }}>{t('batch.disable')}</button>
          <button type="button" className={css.batchButton} onClick={() => { setDialog({ kind: 'move', leafIds: [...state.selection], names: state.selection.map(id => rows.find(row => row.leafId === id)?.shortName ?? id) }) }}>{t('batch.move')}</button>
          <button type="button" className={css.batchButton} onClick={() => { controller.favoriteMany(state.selection) }}>{t('batch.favorite')}</button>
          <button type="button" className={css.batchButton} onClick={() => { invertSelection() }}>{t('panel.batchInvert')}</button>
          <button type="button" className={css.batchButton} onClick={() => { controller.clearSelection() }}>{t('batch.clear')}</button>
        </div>
      ) : null}

      {/* ---------- 覆盖层 ---------- */}
      {state.toast !== undefined ? (
        <div className={css.toast} data-kind={state.toast.kind} role="status">
          <span>{state.toast.message}</span>
          {state.toast.action === 'undo' ? <button type="button" className={css.toastUndo} onClick={() => { controller.undoLastToggle(); controller.dismissToast() }}>{t('toast.undo')}</button> : null}
          <button type="button" aria-label="dismiss" onClick={() => { controller.dismissToast() }}>×</button>
        </div>
      ) : null}

      {menu !== null ? <ContextMenu x={menu.x} y={menu.y} items={menu.items} onClose={() => { setMenu(null) }} /> : null}

      {dialog?.kind === 'confirm' ? (
        <div className={css.overlay} role="dialog" aria-modal="true">
          <div className={css.dialog}>
            <div className={css.dialogStripe} aria-hidden="true" />
            <h3 className={css.dialogTitle}>{dialog.title}</h3>
            <p className={css.dialogMessage}>{dialog.message}</p>
            <div className={css.dialogActions}>
              <button type="button" className={css.dialogCancel} onClick={() => { setDialog(null) }}>{t('confirm.cancel')}</button>
              <button type="button" className={css.dialogOk} onClick={() => { setDialog(null); dialog.onOk() }}>{dialog.okLabel}</button>
            </div>
          </div>
        </div>
      ) : null}

      {dialog?.kind === 'prompt' ? (
        <PromptDialog title={dialog.title} initial={dialog.initial} placeholder={t('dialog.groupNamePlaceholder')} confirmLabel={t('confirm.okGeneric')} onConfirm={(value) => { setDialog(null); dialog.onConfirm(value) }} onCancel={() => { setDialog(null) }} />
      ) : null}

      {dialog?.kind === 'move' ? (
        <MovePickerDialog pluginName={dialog.names.length === 1 ? dialog.names[0] : t('batch.bar', { count: dialog.names.length })} groups={orderedGroups} currentGroupId={dialog.leafIds.length === 1 ? groupIdOf(dialog.leafIds[0]) : null} onPick={(groupId) => { if (dialog.leafIds.length === 1) controller.assignPlugin(dialog.leafIds[0], groupId); else controller.assignMany(dialog.leafIds, groupId); setDialog(null) }} onCancel={() => { setDialog(null) }} />
      ) : null}
    </div>
  )
}
