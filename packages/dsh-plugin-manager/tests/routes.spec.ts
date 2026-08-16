/**
 * Route-handler tests: drive makeRoutes' handlers directly with fake
 * req/res objects (the live host already proved the real-HTTP serving path
 * for these handlers; here we verify the leaf-id guards, patch writes, and
 * snapshot reads).
 */

import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { buildSnapshot } from '../src/inventory.ts'
import type { EntryLike, LoaderLike } from '../src/loader-types.ts'
import { parseManaged, readPatchFile } from '../src/patch-manager.ts'
import { makeRoutes } from '../src/routes.ts'
import type { IncomingMessage, ServerResponse } from 'node:http'

const FIBER_ACTIVE = { state: 2 }

function entry(leafId: string, name: string, extra: Partial<EntryLike> = {}): EntryLike {
  return {
    id: `include:${leafId}`,
    options: { id: leafId, name, ...(extra.options ?? {}) },
    disabled: false,
    fiber: FIBER_ACTIVE,
    ...extra,
  }
}

/** Minimal IncomingMessage fake (loopback, optional JSON body). */
function fakeReq(method: string, url: string, body?: string): IncomingMessage {
  return {
    method,
    url,
    socket: { remoteAddress: '127.0.0.1' },
    headers: { host: '127.0.0.1:3080', 'sec-fetch-site': 'same-origin' },
    ...(body === undefined ? {} : {
      async *[Symbol.asyncIterator]() { yield Buffer.from(body) },
    }),
  } as unknown as IncomingMessage
}

/** Minimal ServerResponse fake capturing the outcome. */
function fakeRes(): ServerResponse & { captured: { status: number; body: string } } {
  const captured = { status: 0, body: '' }
  return Object.assign({} as ServerResponse, {
    captured,
    writeHead(status: number) { captured.status = status },
    end(payload: string) { captured.body += payload },
  })
}

let dir: string
let patchPath: string
let routes: ReturnType<typeof makeRoutes>

const SELF_LEAF = 'ui-plugin-manager'

function makeLoader(): LoaderLike {
  const rows: EntryLike[] = [
    entry('include', 'cordis:include', { subtree: {} }),
    entry('ssh', '@linxin666/dsh-ssh'),
    entry('live-stats', '@linxin666/dsh-live-stats'),
    entry('tool-bash', '@deepseek-ai/dsh-tool-bash'),
    entry(SELF_LEAF, '@qlsf/dsh-plugin-manager'),
  ]
  return { entries: () => rows[Symbol.iterator]() }
}

function call(method: string, path: string, body?: string) {
  const route = routes.find(r => r.path === path)
  if (route === undefined) throw new Error(`no route ${path}`)
  const res = fakeRes()
  void route.handler(fakeReq(method, path, body), res)
  return res
}

async function callAsync(method: string, path: string, body?: string) {
  const route = routes.find(r => r.path === path)
  if (route === undefined) throw new Error(`no route ${path}`)
  const res = fakeRes()
  await route.handler(fakeReq(method, path, body), res)
  return res
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'pm-routes-'))
  patchPath = join(dir, 'cordis.patch.yml')
  const loader = makeLoader()
  const managedIds = () => parseManaged(readPatchFile(patchPath)).ids
  const snapshot = () => buildSnapshot(loader, managedIds(), SELF_LEAF, `include:${SELF_LEAF}`, patchPath)
  const findEntry = (leafId: string) => {
    for (const row of loader.entries()) if (row.options.id === leafId) return row
    return undefined
  }
  routes = makeRoutes({ snapshot, patchPath, selfId: SELF_LEAF, findEntry })
})

afterEach(() => {
  rmSync(dir, { recursive: true, force: true })
})

describe('plugin-manager route handlers', () => {
  it('lists entries with leaf ids and guards', () => {
    const res = call('GET', '/api/dsh-plugin-manager/list')
    expect(res.captured.status).toBe(200)
    const body = JSON.parse(res.captured.body) as { entries: Array<{ leafId: string; guard?: string }>; selfId: string }
    expect(body.selfId).toBe(`include:${SELF_LEAF}`)
    expect(body.entries.find(row => row.leafId === 'ssh')?.guard).toBeUndefined()
    expect(body.entries.find(row => row.leafId === SELF_LEAF)?.guard).toBe('self')
    expect(body.entries.find(row => row.leafId === 'include')?.guard).toBe('nested')
  })

  it('refuses unknown, self, and group-container ids', async () => {
    const unknown = await callAsync('POST', '/api/dsh-plugin-manager/set-enabled', JSON.stringify({ id: 'nope', enabled: false }))
    expect(unknown.captured.status).toBe(404)
    const self = await callAsync('POST', '/api/dsh-plugin-manager/set-enabled', JSON.stringify({ id: SELF_LEAF, enabled: false }))
    expect(self.captured.status).toBe(409)
    const container = await callAsync('POST', '/api/dsh-plugin-manager/set-enabled', JSON.stringify({ id: 'include', enabled: false }))
    expect(container.captured.status).toBe(409)
  })

  it('toggles a third-party plugin through the managed patch section', async () => {
    const off = await callAsync('POST', '/api/dsh-plugin-manager/set-enabled', JSON.stringify({ id: 'ssh', enabled: false }))
    expect(off.captured.status).toBe(200)
    const body = JSON.parse(off.captured.body) as { ok: boolean; managedIds: string[] }
    expect(body.ok).toBe(true)
    expect(body.managedIds).toEqual(['ssh'])
    const file = readFileSync(patchPath, 'utf8')
    expect(file).toContain("- id: 'ssh'")
    expect(file).toContain('disabled: true')
    expect(parseManaged(file).ids).toEqual(new Set(['ssh']))

    // 列表读出 managed 标记（状态生效由 dsh 配置热重载器完成）
    const list = call('GET', '/api/dsh-plugin-manager/list')
    const listed = JSON.parse(list.captured.body) as { entries: Array<{ leafId: string; managed: boolean }> }
    expect(listed.entries.find(row => row.leafId === 'ssh')?.managed).toBe(true)

    // 重新启用：托管行移除，回落到组合默认
    const on = await callAsync('POST', '/api/dsh-plugin-manager/set-enabled', JSON.stringify({ id: 'ssh', enabled: true }))
    expect(on.captured.status).toBe(200)
    const after = readFileSync(patchPath, 'utf8')
    expect(parseManaged(after).ids.size).toBe(0)
    expect(after).not.toContain("- id: 'ssh'")
  })

  it('rejects malformed bodies', async () => {
    const bad = await callAsync('POST', '/api/dsh-plugin-manager/set-enabled', JSON.stringify({ id: 'ssh' }))
    expect(bad.captured.status).toBe(400)
    const hostile = await callAsync('POST', '/api/dsh-plugin-manager/set-enabled', JSON.stringify({ id: "a'\n- id: evil", enabled: false }))
    expect(hostile.captured.status).toBe(400)
  })
})
