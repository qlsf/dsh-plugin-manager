/**
 * Manager panel mounting (board-mount precedent): the conversation slot is
 * single-occupant, so the panel takes over the center column at the DOM
 * level — a container appended inside the center column, a React root React
 * never manages, and a stylesheet rule hides the conversation content while
 * the panel is active. Toggling is a data attribute on <html>.
 */
import { Component, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import type { ManagerController } from './controller.ts'
import { ManagerPanel } from './panel/ManagerPanel.tsx'
import css from './panel/manager.module.css'

/** The injected panel container (kept in the DOM, hidden when inactive). */
export const PANEL_VIEW_SELECTOR = '[data-dsh-pluginmanager-view]'

const CONVERSATION_COLUMN_SELECTOR = '[data-pane="conversation"], [class*="centerCol"]'
const ACTIVE_ATTR = 'data-dsh-pluginmanager-active'
/** The sibling panels' activation attributes, removed when this panel opens. */
const OTHER_ACTIVE_ATTRS = ['data-dsh-taskboard-active', 'data-dsh-ssh-active']
/** Cross-plugin activation event; detail is the activating panel name. */
const ACTIVATE_EVENT = 'dsh-panel-activate'
/** Error boundary: a panel render failure must be visible, never a blank takeover. */
class PanelErrorBoundary extends Component<{ children: ReactNode }, { error: unknown }> {
  state: { error: unknown } = { error: undefined }

  static getDerivedStateFromError(error: unknown): { error: unknown } {
    return { error }
  }

  render(): ReactNode {
    if (this.state.error !== undefined) {
      return (
        <div className={css.boundaryError} role="alert">
          <strong>插件管理面板渲染失败</strong>
          <code>{String(this.state.error)}</code>
        </div>
      )
    }
    return this.props.children
  }
}

const PANEL_NAME = 'pluginmanager'
/** Sibling panel names that evict this one when they open. */
const SIBLING_PANELS = new Set(['taskboard', 'ssh'])

/** Find the center column, or undefined while the frame is not mounted. */
function conversationColumn(): HTMLElement | undefined {
  return document.querySelector<HTMLElement>(CONVERSATION_COLUMN_SELECTOR) ?? undefined
}

/**
 * Mount the manager React tree into the center column and bind its
 * visibility to the controller's panelOpen state.
 * @param controller - the manager controller driving the view.
 * @returns disposer unmounting the tree and restoring the column.
 */
export function mountManagerPanel(controller: ManagerController): () => void {
  let root: Root | undefined
  let container: HTMLDivElement | undefined

  const ensure = (): void => {
    if (container !== undefined) return
    const column = conversationColumn()
    if (column === undefined) return
    container = document.createElement('div')
    container.dataset.dshPluginmanagerView = ''
    container.className = css.panelView
    column.appendChild(container)
    root = createRoot(container)
    root.render(
      <PanelErrorBoundary>
        <ManagerPanel controller={controller} onClose={() => { controller.closePanel() }} />
      </PanelErrorBoundary>,
    )
  }

  // The frame mounts after boot settlement; watch for the column's arrival.
  const waitObserver = new MutationObserver(() => { ensure() })
  waitObserver.observe(document.body, { childList: true, subtree: true })

  const applyActive = (): void => {
    if (controller.getSnapshot().panelOpen) {
      // Single-occupant center column: opening this panel must evict the
      // sibling panels (task board / ssh) — both their html attributes and
      // their controller state.
      for (const attr of OTHER_ACTIVE_ATTRS) document.documentElement.removeAttribute(attr)
      document.documentElement.setAttribute(ACTIVE_ATTR, '')
      document.dispatchEvent(new CustomEvent(ACTIVATE_EVENT, { detail: PANEL_NAME }))
    } else {
      document.documentElement.removeAttribute(ACTIVE_ATTR)
    }
  }
  const onOtherActivate = (event: Event): void => {
    const detail = (event as CustomEvent).detail as string
    if (SIBLING_PANELS.has(detail) && controller.getSnapshot().panelOpen) {
      controller.closePanel()
    }
  }
  // Jump out on sidebar context clicks: clicking a session/workspace row
  // hands the center column back to the conversation. Capture phase, so the
  // panel closes before the shell processes the click.
  const SIDEBAR_ROW_SELECTOR = '[class*="sessionRow"], [class*="projectRow"], [class*="searchResultRow"], [class*="searchResultWorkspace"], [class*="newSession"]'
  const onClickSidebarRow = (event: MouseEvent): void => {
    if (!controller.getSnapshot().panelOpen) return
    const target = event.target as HTMLElement | null
    if (target === null) return
    if (target.closest(SIDEBAR_ROW_SELECTOR) !== null) controller.closePanel()
  }
  document.addEventListener('click', onClickSidebarRow, true)
  document.addEventListener(ACTIVATE_EVENT, onOtherActivate)
  const unsubscribe = controller.subscribe(applyActive)
  applyActive()
  ensure()

  return () => {
    document.removeEventListener('click', onClickSidebarRow, true)
    document.removeEventListener(ACTIVATE_EVENT, onOtherActivate)
    waitObserver.disconnect()
    unsubscribe()
    document.documentElement.removeAttribute(ACTIVE_ATTR)
    root?.unmount()
    root = undefined
    container?.remove()
    container = undefined
  }
}
