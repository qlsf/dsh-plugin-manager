/**
 * 构成主义风格覆盖层：右键菜单、输入对话框、分组选择器。
 * 全部定位在面板内部（fixed 坐标 + 视口钳制），点击外部/Escape 关闭。
 */

import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { PluginGroup } from '../groups.ts'
import { makeT } from '../locales.ts'
import css from './manager.module.css'

/** 一个右键菜单项。 */
export interface MenuItem {
  id: string
  label: string
  danger?: boolean
  disabled?: boolean
  onSelect?: () => void
}

/** 右键菜单：视口钳制 + 点击外部/Escape/滚动关闭。 */
export function ContextMenu({ x, y, items, onClose }: {
  x: number
  y: number
  items: MenuItem[]
  onClose: () => void
}): ReactNode {
  const ref = useRef<HTMLDivElement>(null)
  const [position, setPosition] = useState({ x, y })

  useEffect(() => {
    const element = ref.current
    if (element === null) return
    const rect = element.getBoundingClientRect()
    const clampedX = Math.min(position.x, window.innerWidth - rect.width - 8)
    const clampedY = Math.min(position.y, window.innerHeight - rect.height - 8)
    setPosition({ x: Math.max(8, clampedX), y: Math.max(8, clampedY) })
  }, [])

  useEffect(() => {
    const close = (): void => { onClose() }
    const onKey = (event: KeyboardEvent): void => { if (event.key === 'Escape') onClose() }
    const onPointer = (event: MouseEvent): void => {
      const target = event.target as HTMLElement | null
      if (target !== null && ref.current?.contains(target)) return
      onClose()
    }
    window.addEventListener('scroll', close, true)
    window.addEventListener('resize', close)
    window.addEventListener('keydown', onKey)
    // 捕获期：菜单刚打开时同一指针按下不应立即关闭自身。
    window.addEventListener('pointerdown', onPointer, true)
    window.addEventListener('blur', close)
    return () => {
      window.removeEventListener('scroll', close, true)
      window.removeEventListener('resize', close)
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('pointerdown', onPointer, true)
      window.removeEventListener('blur', close)
    }
  }, [onClose])

  return (
    <div ref={ref} className={css.contextMenu} style={{ left: position.x, top: position.y }} role="menu">
      <div className={css.menuCorner} aria-hidden="true">МЕНЮ</div>
      {items.map(item => (
        <button
          key={item.id}
          type="button"
          role="menuitem"
          className={css.menuItem}
          data-danger={item.danger === true ? 'true' : undefined}
          disabled={item.disabled === true}
          onClick={() => {
            onClose()
            item.onSelect?.()
          }}
        >
          <span className={css.menuMark} aria-hidden="true" />
          <span>{item.label}</span>
        </button>
      ))}
    </div>
  )
}

/** 单输入对话框（新建 / 重命名分组）。 */
export function PromptDialog({
  title,
  initial,
  placeholder,
  confirmLabel,
  onConfirm,
  onCancel,
}: {
  title: string
  initial: string
  placeholder: string
  confirmLabel: string
  onConfirm: (value: string) => void
  onCancel: () => void
}): ReactNode {
  const t = makeT()
  const [value, setValue] = useState(initial)
  const submit = (): void => {
    const trimmed = value.trim()
    if (trimmed.length === 0) return
    onConfirm(trimmed)
  }
  return (
    <div className={css.overlay} role="dialog" aria-modal="true">
      <div className={css.dialog}>
        <div className={css.dialogStripe} aria-hidden="true" />
        <h3 className={css.dialogTitle}>{title}</h3>
        <label className={css.dialogField}>
          <span>{t('dialog.groupName')}</span>
          <input
            type="text"
            className={css.dialogInput}
            value={value}
            placeholder={placeholder}
            maxLength={24}
            autoFocus
            onChange={(event) => { setValue(event.currentTarget.value) }}
            onKeyDown={(event) => { if (event.key === 'Enter') submit() }}
          />
          {value.trim().length === 0 ? <em className={css.dialogError}>{t('dialog.nameRequired')}</em> : null}
        </label>
        <div className={css.dialogActions}>
          <button type="button" className={css.dialogCancel} onClick={onCancel}>{t('confirm.cancel')}</button>
          <button type="button" className={css.dialogOk} disabled={value.trim().length === 0} onClick={submit}>{confirmLabel}</button>
        </div>
      </div>
    </div>
  )
}

/** 分组选择器（把插件移动到某分组 / 未分组）。 */
export function MovePickerDialog({
  pluginName,
  groups,
  currentGroupId,
  onPick,
  onCancel,
}: {
  pluginName: string
  groups: PluginGroup[]
  currentGroupId: string | null
  onPick: (groupId: string | null) => void
  onCancel: () => void
}): ReactNode {
  const t = makeT()
  return (
    <div className={css.overlay} role="dialog" aria-modal="true">
      <div className={css.dialog}>
        <div className={css.dialogStripe} aria-hidden="true" />
        <h3 className={css.dialogTitle}>{t('dialog.moveTitle', { name: pluginName })}</h3>
        <ul className={css.pickerList}>
          <li>
            <button
              type="button"
              className={css.pickerRow}
              data-current={currentGroupId === null ? 'true' : undefined}
              onClick={() => { onPick(null) }}
            >
              <span className={css.menuMark} aria-hidden="true" />
              <span>{t('panel.ungrouped')}</span>
            </button>
          </li>
          {groups.map(group => (
            <li key={group.id}>
              <button
                type="button"
                className={css.pickerRow}
                data-current={currentGroupId === group.id ? 'true' : undefined}
                onClick={() => { onPick(group.id) }}
              >
                <span className={css.menuMark} aria-hidden="true" />
                <span>{group.name}</span>
              </button>
            </li>
          ))}
        </ul>
        <div className={css.dialogActions}>
          <button type="button" className={css.dialogCancel} onClick={onCancel}>{t('confirm.cancel')}</button>
        </div>
      </div>
    </div>
  )
}
