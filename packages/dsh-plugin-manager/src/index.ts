/**
 * dsh-plugin-manager — host half. Reads the live cordis Loader inventory,
 * classifies entries into builtin vs third-party plugins, exposes the
 * /api/dsh-plugin-manager route family (list / set-enabled / meta), and
 * toggles entries through the managed section of ~/.dsh/cordis.patch.yml
 * (hot-reloaded by the dsh config watcher — no restart). The browser half
 * (./client) renders the sidebar entry and the manager panel. Everything
 * rides official NPM SDK packages — no dsh source changes.
 */

import type { Context } from '@deepseek-ai/cordis'
import { installSettingsSection, settingsNamespace } from '@deepseek-ai/dsh-settings'
import z from 'schemastery'
import type {} from '@deepseek-ai/dsh-host-webserver'
import type {} from '@deepseek-ai/dsh-system-prompt'
import { buildSnapshot } from './inventory.ts'
import type { EntryLike } from './loader-types.ts'
import { parseManaged, patchPathOf, readPatchFile } from './patch-manager.ts'
import { makeRoutes } from './routes.ts'

/** Stable cordis plugin name. */
export const name = 'plugin-manager'

/** Services required before the manager surfaces can mount. */
export const inject = ['webServer', 'systemPrompt']

/**
 * Settings namespace of the manager capability — the section the web
 * settings surface edits. Spelled here rather than imported: the browser
 * half spells the same value and must not depend on a Host package.
 */
export const PLUGIN_MANAGER_SETTINGS_NAMESPACE = settingsNamespace('dsh-plugin-manager')

/** Plugin config, validated by the same-named schemastery schema. */
export interface Config {
  /**
   * When true (default), a system-prompt section announces the manager to
   * every agent. Set false to keep it silent.
   */
  announceToAgent?: boolean
  /** Master switch for the plugin (routes, prompt section, browser half). */
  enabled?: boolean
}

export const Config: z<Config> = z.object({
  announceToAgent: z.boolean().default(true),
  enabled: z.boolean().default(true),
})

/** Schema default, re-read for hand-built test contexts (the loader applies them normally). */
const DEFAULT_ANNOUNCE = true

/** Order of the announcement section within the tool-guidance band. */
const SECTION_ORDER = 240

/** Model-facing announcement: plugin presence, capabilities, and limits. */
export const PLUGIN_MANAGER_GUIDANCE = '本机已安装 dsh-plugin-manager 插件（DSH Web GUI 插件管理面板，构成主义风格界面）：侧边栏「插件管理」入口；开源仓库 github.com/qlsf/dsh-plugin-manager。能力：每个插件带 10 字以内中文简述，按内置/第三方分类；支持自定义分组、拖动插件移动分组、右键菜单（移动/复制/批量启停/重命名/删除分组）；支持搜索、状态筛选、查看模块名与 loader id；可启用/禁用插件，改动写入 ~/.dsh/cordis.patch.yml 的托管段并由 dsh 配置热重载器数秒内生效（无需重启）；支持导出/导入配置快照 JSON；分组数据存浏览器 localStorage（键 dsh.pluginManager.groups.v1）。限制：内置插件禁用需用户确认且可能影响宿主功能；插件管理自身与分组行不可禁用；托管段仅管理用户在本面板做过开关的条目；改动热生效约有数秒延迟。用户提到「插件管理 / 管理插件 / 插件列表分类 / 禁用插件 / 插件分组」时即指本插件，请据此协作。'

/**
 * Mount the inventory routes, patch manager, and announcement.
 * @param ctx - host plugin context carrying webServer/systemPrompt (loader is always provided).
 * @param config - resolved plugin config (schema defaults applied by the loader).
 */
export function apply(ctx: Context, config?: Config): void {
  const loader = ctx.loader
  if (loader === undefined) throw new Error('dsh-plugin-manager: loader service unavailable')

  // The live source the surfaces read: the settings section once the web
  // settings surface is served, the composition entry otherwise.
  let current: () => Config = () => config ?? {}
  const resolve = (): Config => ({
    announceToAgent: current().announceToAgent ?? DEFAULT_ANNOUNCE,
    enabled: current().enabled ?? true,
  })

  // This plugin's own row — the fiber whose apply() is running right now.
  // It must never be toggleable: disabling it would dispose the very fiber
  // handling the request (and the panel itself would vanish).
  const selfId: string | null = ctx.fiber.entry?.id ?? null
  const selfLeafId: string | null = ctx.fiber.entry?.options.id ?? null
  const patchPath = patchPathOf()

  // Read the managed section on every call: the file is the durable truth
  // and the config watcher may be mid-reload at any moment.
  const managedIds = (): Set<string> => parseManaged(readPatchFile(patchPath)).ids
  const snapshot = () => buildSnapshot(loader, managedIds(), selfLeafId, selfId, patchPath)
  // Patch rows target LEAF ids (the include indexes its config list by the
  // raw row id), so lookups and guards compare against options.id.
  const findEntry = (leafId: string): EntryLike | undefined => {
    for (const entry of loader.entries()) {
      if (entry.options.id === leafId) return entry
    }
    return undefined
  }

  const routes = makeRoutes({ snapshot, patchPath, selfId: selfLeafId, findEntry })
  let disposeSection: (() => void) | undefined
  let disposeRoutes: (() => void) | undefined

  const sync = (): void => {
    const value = resolve()
    if (disposeSection !== undefined) {
      disposeSection()
      disposeSection = undefined
    }
    if (disposeRoutes !== undefined) {
      disposeRoutes()
      disposeRoutes = undefined
    }
    if (!value.enabled) return
    if (value.announceToAgent) {
      disposeSection = ctx.systemPrompt.section({
        name: 'plugin:dsh-plugin-manager',
        order: SECTION_ORDER,
        text: PLUGIN_MANAGER_GUIDANCE,
      })
    }
    disposeRoutes = ctx.effect(
      () => {
        const disposers = routes.map(route => ctx.webServer.register(route))
        return () => { for (const dispose of disposers) dispose() }
      },
      'dsh-plugin-manager: routes',
    )
  }

  installSettingsSection(ctx, PLUGIN_MANAGER_SETTINGS_NAMESPACE, Config, config ?? {}, {
    setSource: (source) => {
      current = source
      sync()
    },
    onChange: sync,
  })

  // Initial registration from the composition entry (covers deployments with
  // no settings service, whose installSettingsSection never fires its hooks).
  sync()
}
