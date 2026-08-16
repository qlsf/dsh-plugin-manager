// @vitest-environment jsdom
/**
 * 在 jsdom 里真实渲染 ManagerPanel（真实 React 18），复现用户
 * 「点击插件管理一片空白」的问题：任何渲染期异常都会在这里暴露。
 */

import { act } from 'react-dom/test-utils'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

import { ManagerController } from '../src/client/controller.ts'
import { ManagerPanel } from '../src/client/panel/ManagerPanel.tsx'
import type { PluginManagerSnapshot } from '../src/protocol.ts'

const SNAPSHOT: PluginManagerSnapshot = {
  patchPath: '/tmp/cordis.patch.yml',
  selfId: 'include:ui-plugin-manager',
  generatedAt: 1,
  entries: [
    { id: 'include:tool-bash', leafId: 'tool-bash', name: '@deepseek-ai/dsh-tool-bash', shortName: 'dsh-tool-bash', kind: 'builtin', bundle: '@deepseek-ai', enabled: true, managed: false, fiberPhase: 'active' },
    { id: 'include:ssh', leafId: 'ssh', name: '@linxin666/dsh-ssh', shortName: 'dsh-ssh', kind: 'plugin', bundle: '@linxin666', enabled: true, managed: false, fiberPhase: 'active' },
    { id: 'include:pet', leafId: 'pet', name: '@linxin666/dsh-pet', shortName: 'dsh-pet', kind: 'plugin', bundle: '@linxin666', enabled: false, managed: false, fiberPhase: null },
    { id: 'include:ui-plugin-manager', leafId: 'ui-plugin-manager', name: '@qlsf/dsh-plugin-manager', shortName: 'dsh-plugin-manager', kind: 'plugin', bundle: '@linxin666', enabled: true, managed: false, guard: 'self', fiberPhase: 'active' },
  ],
}

let container: HTMLDivElement
let root: ReturnType<typeof createRoot>
let controller: ManagerController

beforeEach(() => {
  // 拦截 fetch：list/meta 返回固定快照
  // 记录 set-enabled 调用，供断言使用
  ;(globalThis as Record<string, unknown>).pmSetCalls = []
  globalThis.fetch = (async (input: unknown, init?: RequestInit) => {
    const url = String(input)
    if (url.includes('/list')) {
      return new Response(JSON.stringify(SNAPSHOT), { status: 200, headers: { 'content-type': 'application/json' } })
    }
    if (url.includes('/set-enabled')) {
      ;((globalThis as Record<string, unknown>).pmSetCalls as Array<unknown>).push(init?.body)
      return new Response(JSON.stringify({ ok: true, id: 'x', enabled: true, managedIds: [] }), { status: 200, headers: { 'content-type': 'application/json' } })
    }
    return new Response(JSON.stringify({ patchPath: '/tmp/cordis.patch.yml', managedIds: [], selfId: 'include:ui-plugin-manager' }), { status: 200, headers: { 'content-type': 'application/json' } })
  }) as typeof fetch
  document.documentElement.lang = 'zh-CN'
  window.localStorage.clear()
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  controller = new ManagerController()
})

afterEach(() => {
  act(() => { root.unmount() })
  controller.dispose()
  container.remove()
})

describe('ManagerPanel rendering', () => {
  it('renders the loading state without throwing', async () => {
    await act(async () => {
      root.render(<ManagerPanel controller={controller} />)
    })
    expect(container.textContent).toContain('插件管理')
  })

  it('renders rows with Chinese descriptions after the inventory loads', async () => {
    await act(async () => {
      root.render(<ManagerPanel controller={controller} />)
      controller.start()
      await new Promise(resolve => { setTimeout(resolve, 50) })
    })
    const text = container.textContent ?? ''
    expect(text).toContain('dsh-ssh')
    expect(text).toContain('SSH 远程运维')
    // 默认只看第三方：内置插件不应出现
    expect(text).not.toContain('dsh-tool-bash')
    // 切到「全部」来源后内置可见
    await act(async () => { controller.setKindFilter('all') })
    expect(container.textContent).toContain('dsh-tool-bash')
    expect(container.textContent).toContain('命令执行')
  })

  it('switches view tabs (收藏 tab filters to favorites)', async () => {
    await act(async () => {
      root.render(<ManagerPanel controller={controller} />)
      controller.start()
      await new Promise(resolve => { setTimeout(resolve, 50) })
    })
    controller.toggleFavorite('ssh')
    await act(async () => { controller.setView('favorites') })
    const text = container.textContent ?? ''
    expect(text).toContain('dsh-ssh')
    expect(text).not.toContain('dsh-plugin-manager')
    await act(async () => { controller.setView('all') })
  })

  it('header status buttons switch view and keep the kind filter', async () => {
    await act(async () => {
      root.render(<ManagerPanel controller={controller} />)
      controller.start()
      await new Promise(resolve => { setTimeout(resolve, 50) })
    })
    // 默认第三方 + 全部：两个第三方都可见
    expect(container.textContent).toContain('dsh-ssh')
    expect(container.textContent).toContain('dsh-pet')
    // 点「已启用」→ 只剩已启用的第三方（内置依旧被来源筛选排除）
    const enabledBtn = [...container.querySelectorAll('button')].find(btn => btn.textContent?.includes('已启用'))
    expect(enabledBtn).toBeDefined()
    await act(async () => { enabledBtn?.click() })
    let text = container.textContent ?? ''
    expect(text).toContain('dsh-ssh')
    expect(text).not.toContain('dsh-pet')
    expect(text).not.toContain('dsh-tool-bash')
    // 点「已禁用」→ 只剩已禁用的第三方
    const disabledBtn = [...container.querySelectorAll('button')].find(btn => btn.textContent?.includes('已禁用'))
    await act(async () => { disabledBtn?.click() })
    text = container.textContent ?? ''
    expect(text).toContain('dsh-pet')
    expect(text).not.toContain('dsh-ssh')
  })

  it('group chip resets the kind filter (built-in + group no longer leaks)', async () => {
    await act(async () => {
      root.render(<ManagerPanel controller={controller} />)
      controller.start()
      await new Promise(resolve => { setTimeout(resolve, 50) })
    })
    controller.createGroup('工作台')
    const groupId = controller.getSnapshot().groupState.groups[0].id
    controller.assignPlugin('ssh', groupId)
    await act(async () => {})
    // 先点「内置」来源
    const builtinChip = [...container.querySelectorAll('button')].find(btn => btn.textContent === '内置')
    await act(async () => { builtinChip?.click() })
    expect(controller.getSnapshot().kindFilter).toBe('builtin')
    // 再点「工作台」分组：来源应重置为全部，只显示组内插件
    const chip = [...container.querySelectorAll('button')].find(btn => btn.textContent?.includes('工作台')) as HTMLButtonElement
    await act(async () => { chip.click() })
    expect(controller.getSnapshot().kindFilter).toBe('all')
    const text = container.textContent ?? ''
    expect(text).toContain('dsh-ssh')
    expect(text).not.toContain('dsh-tool-bash')
    // 点「内置」来源后分组选择被清除
    await act(async () => { builtinChip?.click() })
    expect(container.textContent).toContain('dsh-tool-bash')
  })

  it('opens a context menu with group actions on right-click', async () => {
    await act(async () => {
      root.render(<ManagerPanel controller={controller} />)
      controller.start()
      await new Promise(resolve => { setTimeout(resolve, 50) })
    })
    const sshRow = [...container.querySelectorAll('[data-plugin-row]')].find(row => (row as HTMLElement).dataset.pluginRow === 'ssh')
    expect(sshRow).toBeDefined()
    await act(async () => {
      sshRow?.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: 80, clientY: 80 }))
    })
    const menuText = container.textContent ?? ''
    expect(menuText).toContain('移动到分组')
    expect(menuText).toContain('复制模块名')
  })

  it('shows a newly-created group as a chip button', async () => {
    await act(async () => {
      root.render(<ManagerPanel controller={controller} />)
      controller.start()
      await new Promise(resolve => { setTimeout(resolve, 50) })
    })
    controller.createGroup('效率工具')
    await act(async () => {})
    // 分组以小按钮（芯片）形式出现
    const chip = [...container.querySelectorAll('button')].find(btn => btn.textContent?.includes('效率工具'))
    expect(chip).toBeDefined()
  })

  it('clicking a group chip shows only that group plugins', async () => {
    await act(async () => {
      root.render(<ManagerPanel controller={controller} />)
      controller.start()
      await new Promise(resolve => { setTimeout(resolve, 50) })
    })
    controller.createGroup('效率工具')
    const groupId = controller.getSnapshot().groupState.groups[0].id
    controller.assignPlugin('ssh', groupId)
    await act(async () => {})
    const chip = [...container.querySelectorAll('button')].find(btn => btn.textContent?.includes('效率工具')) as HTMLButtonElement
    await act(async () => { chip.click() })
    const text = container.textContent ?? ''
    expect(text).toContain('dsh-ssh')
    expect(text).not.toContain('dsh-pet')
  })

  it('disables a third-party plugin directly (no confirm) and confirms for built-ins', async () => {
    await act(async () => {
      root.render(<ManagerPanel controller={controller} />)
      controller.start()
      await new Promise(resolve => { setTimeout(resolve, 50) })
    })
    // 第三方 ssh：直接禁用，无确认对话框
    const sshRow = [...container.querySelectorAll('[data-plugin-row]')].find(row => (row as HTMLElement).dataset.pluginRow === 'ssh')
    expect(sshRow).toBeDefined()
    const sshToggle = sshRow?.querySelector('button[role=switch]') as HTMLButtonElement
    await act(async () => { sshToggle.click() })
    expect(container.textContent).not.toContain('确定禁用')
    const calls = (globalThis as Record<string, unknown>).pmSetCalls as Array<string>
    expect(calls.length).toBe(1)
    expect(JSON.parse(calls[0])).toEqual({ id: 'ssh', enabled: false })
    // 内置 tool-bash：需确认
    await act(async () => { controller.setKindFilter('all') })
    const bashRow = [...container.querySelectorAll('[data-plugin-row]')].find(row => (row as HTMLElement).dataset.pluginRow === 'tool-bash')
    expect(bashRow).toBeDefined()
    const bashToggle = bashRow?.querySelector('button[role=switch]') as HTMLButtonElement
    await act(async () => { bashToggle.click() })
    expect(container.textContent).toContain('禁用内置插件')
  })
})
