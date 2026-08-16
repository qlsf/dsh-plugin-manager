/**
 * Plugin-manager client plugin: wires the framework-free controller to the
 * real client runtime, mounts the sidebar entry and the center-column
 * manager panel, registers the locale dictionaries, and contributes the
 * settings card to the web-ui plugin group. Failure policy: DOM mounting
 * problems are logged, never thrown — an external plugin must not take the
 * GUI down.
 */
import type { ClientContext, SettingsScope, SettingsScopeSpec } from '@deepseek-ai/dsh-client-runtime/client'
import type {} from '@deepseek-ai/dsh-client-ui-slots'
// Type-only: pulls the locale plugin's Context merge (ctx.locale) and its
// LocaleNamespaceMap merge table.
import type {} from '@deepseek-ai/dsh-client-locale/client'
// Type-only: pulls the settings-surface Context merge (ctx.settingsScope).
import type {} from '@deepseek-ai/dsh-client-ui-settings/client'
import { ManagerController } from './controller.ts'
import { claimPluginManagerApply, releasePluginManagerApply } from './apply-guard.ts'
import { mountManagerPanel } from './manager-mount.tsx'
import { mountSidebarEntry } from './sidebar-entry.ts'
import {
  PluginManagerSettingsCard,
  PluginManagerSettingsCardController,
  type PluginManagerSettings,
} from './settings/PluginManagerSettingsCard.tsx'
import { en, zh, type PluginManagerKey } from './locales.ts'

/** Locale namespace this plugin owns. */
const NS = 'plugin-manager'

/** Settings namespace the settings card edits (the Host plugin registers it). */
const SETTINGS_NS = 'dsh-plugin-manager'

declare module '@deepseek-ai/dsh-client-ui-slots' {
  interface LocaleNamespaceMap {
    /** Plugin-manager surface copy. */
    'plugin-manager': PluginManagerKey
  }

  interface SlotMap {
    /**
     * The child slot the Web UI plugin group declares; this card registers
     * into the group instead of the top-level `settings.plugin.item` list.
     * Spelled here with the same shape so this package can register without
     * depending on the sibling UI package.
     */
    'web-ui.plugin.item': { kind: 'list'; scope: 'root'; owner: SettingsPluginItemOwnerProps }
  }
}

/** Owner share of a plugin card (the section supplies nothing). */
export interface SettingsPluginItemOwnerProps {
  /** Marker field: card owner props are intentionally empty. */
  children?: never
}

declare module '@deepseek-ai/cordis' {
  interface Context {
    /**
     * Optional rc.6 compatibility binder provided by dsh-web-ui-settings;
     * absent when that group plugin is not installed, so callers fall back to
     * the official settings scope.
     */
    webUiSettings?: { bind<S>(spec: SettingsScopeSpec<S>): SettingsScope<S> }
  }
}

/** Required services (fiber inject waiting — the runtime must be up first). */
export const inject = ['slots', 'settingsScope', 'locale']

/**
 * Mount the plugin manager.
 * @param ctx - client root context (services: slots, settingsScope, locale).
 */
export function apply(ctx: ClientContext): void {
  // A duplicated client injection (module factory executed twice in one page
  // lifetime) would otherwise mount a second sidebar entry and panel view.
  // First application wins; later calls become no-ops (see apply-guard.ts).
  if (!claimPluginManagerApply()) return

  // Release the claim when this fiber unloads (the loader supports plugin
  // unloads / hot-reloads), so a rebuilt bundle can claim again in the same
  // page instead of being silently dropped.
  ctx.effect(() => releasePluginManagerApply, 'plugin-manager: apply claim')

  ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'plugin-manager: dictionaries')

  // Plugin configuration card: one staged form over the `dsh-plugin-manager`
  // settings namespace, contributed to the Web UI plugin group.
  const binder = ctx.get('webUiSettings') ?? ctx.settingsScope
  const settingsScope = binder.bind<PluginManagerSettings>({ namespace: SETTINGS_NS })
  const settingsCard = new PluginManagerSettingsCardController(settingsScope)
  ctx.slots.inject('web-ui.plugin.item', () => ctx.slots.register({
    name: 'web-ui.plugin.item',
    id: 'plugin-manager',
    order: 120,
    locale: NS,
    inject: () => settingsCard.inject(),
  }, PluginManagerSettingsCard))

  // The sidebar entry and panel view mount once the settings scope settles;
  // while the scope is still loading, the composition default is unknown, so
  // nothing mounts yet. Only an unavailable scope (no settings surface served)
  // falls back to the composition default (enabled).
  // The controller is created ONCE per plugin apply: any unmount/remount cycle
  // (explicit disable/enable from the settings card, client hot reload) keeps
  // the panel's open state and data instead of resetting them.
  const controller = new ManagerController()
  controller.start()
  ctx.effect(() => () => { controller.dispose() }, 'plugin-manager: controller')
  let uiDisposer: (() => void) | undefined
  const mountUi = (): void => {
    if (uiDisposer !== undefined) return
    const disposers: Array<() => void> = []
    try {
      disposers.push(mountSidebarEntry(controller))
      disposers.push(mountManagerPanel(controller))
    } catch (error) {
      // DOM failures degrade the manager, never the GUI.
      console.error('[dsh-plugin-manager] mount failed:', error)
    }
    uiDisposer = () => {
      for (const dispose of disposers.splice(0)) dispose()
      uiDisposer = undefined
    }
  }
  const syncEnabled = (): void => {
    const snapshot = settingsScope.getSnapshot()
    // 只有明确读到 enabled === false 才卸载界面。补丁热重载会让设置服务
    // 短暂进入 loading / 重新下发快照，任务看板的「loading 视为关闭」逻辑
    // 在这里会把面板整体拆掉再重建（重建后面板默认关闭）——任何瞬态都
    // 必须保持现状，mountUi 本身有幂等守卫，重复调用是空操作。
    const disabledExplicitly = snapshot.status === 'ready' && snapshot.value?.enabled === false
    if (disabledExplicitly) uiDisposer?.()
    else mountUi()
  }
  settingsScope.subscribe(syncEnabled)
  syncEnabled()
}
