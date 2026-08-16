/**
 * The /api/dsh-plugin-manager route family: inventory snapshot, hot
 * enable/disable through the managed patch section, and meta (patch path +
 * managed ids). Every route carries a loopback-only trust fence (plus
 * browser same-origin markers) — same stance as the dsh-ssh routes.
 */

import type { IncomingMessage, ServerResponse } from 'node:http'
import type { WebRoute } from '@deepseek-ai/dsh-host-webserver'
import type {
  PluginManagerMeta,
  PluginManagerSnapshot,
  SetEnabledResult,
} from './protocol.ts'
import { guardOf, rowOf } from './inventory.ts'
import { MANAGED_ID_RE, parseManaged, readPatchFile, setEntryEnabled } from './patch-manager.ts'
import type { EntryLike, LoaderLike } from './loader-types.ts'

/** Cap on JSON request bodies (set-enabled payloads are tiny). */
const MAX_JSON_BODY_BYTES = 16 * 1024

/** Loopback literal check plus browser same-origin markers (mirrors dsh-ssh). */
function isLoopbackRequest(request: IncomingMessage): boolean {
  const address = request.socket.remoteAddress
  if (address !== '127.0.0.1' && address !== '::1' && address !== '::ffff:127.0.0.1') return false
  const host = request.headers.host
  if (typeof host !== 'string') return false
  let hostUrl: URL
  try {
    hostUrl = new URL(`http://${host}`)
  } catch {
    return false
  }
  if (hostUrl.hostname !== '127.0.0.1' && hostUrl.hostname !== 'localhost' && hostUrl.hostname !== '[::1]') return false
  if (request.headers['sec-fetch-site'] === 'cross-site') return false
  const origin = request.headers.origin
  if (origin === undefined) return true
  try {
    return new URL(origin).host === hostUrl.host
  } catch {
    return false
  }
}

/** One JSON response. */
function writeJson(res: ServerResponse, status: number, body: unknown): void {
  const payload = JSON.stringify(body)
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'referrer-policy': 'no-referrer' })
  res.end(payload)
}

/** Read a JSON request body (undefined when too large or unparseable). */
async function readJsonBody(req: IncomingMessage): Promise<Record<string, unknown> | undefined> {
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of req) {
    const buffer = chunk as Buffer
    size += buffer.length
    if (size > MAX_JSON_BODY_BYTES) return undefined
    chunks.push(buffer)
  }
  try {
    const parsed: unknown = JSON.parse(Buffer.concat(chunks).toString('utf8'))
    return typeof parsed === 'object' && parsed !== null ? parsed as Record<string, unknown> : undefined
  } catch {
    return undefined
  }
}

/** Route family dependencies. */
export interface PluginManagerRoutesDeps {
  /** Read the live inventory snapshot. */
  snapshot: () => PluginManagerSnapshot
  /** Patch file path the managed section lives in. */
  patchPath: string
  /** This plugin's own LEAF entry id (never toggleable). */
  selfId: string | null
  /** Resolve one live entry by its leaf id (the id a patch row targets). */
  findEntry: (leafId: string) => EntryLike | undefined
}

/**
 * Build every /api/dsh-plugin-manager route (exact paths).
 * @param deps - snapshot/meta readers and the loader lookup.
 * @returns the web routes to register.
 */
export function makeRoutes(deps: PluginManagerRoutesDeps): WebRoute[] {
  const { snapshot, patchPath, selfId, findEntry } = deps

  const guard = (req: IncomingMessage, res: ServerResponse, method: string): boolean => {
    if (!isLoopbackRequest(req)) {
      writeJson(res, 403, { error: 'forbidden: loopback-only' })
      return false
    }
    if (req.method !== method) {
      writeJson(res, 405, { error: `method not allowed: ${req.method}` })
      return false
    }
    return true
  }

  const routes: WebRoute[] = []

  routes.push({
    kind: 'exact',
    path: '/api/dsh-plugin-manager/list',
    handler: (req, res) => {
      if (!guard(req, res, 'GET')) return
      writeJson(res, 200, snapshot())
    },
  })

  routes.push({
    kind: 'exact',
    path: '/api/dsh-plugin-manager/meta',
    handler: (req, res) => {
      if (!guard(req, res, 'GET')) return
      const { ids } = parseManaged(readPatchFile(patchPath))
      const body: PluginManagerMeta = { patchPath, managedIds: [...ids].sort(), selfId }
      writeJson(res, 200, body)
    },
  })

  routes.push({
    kind: 'exact',
    path: '/api/dsh-plugin-manager/set-enabled',
    handler: async (req, res) => {
      if (!guard(req, res, 'POST')) return
      const body = await readJsonBody(req)
      if (body === undefined) {
        writeJson(res, 400, { error: 'invalid JSON body' })
        return
      }
      const id = typeof body.id === 'string' ? body.id : ''
      const enabled = body.enabled
      if (id.length === 0 || typeof enabled !== 'boolean') {
        writeJson(res, 400, { error: 'expected {id: string, enabled: boolean}' })
        return
      }
      if (!MANAGED_ID_RE.test(id)) {
        writeJson(res, 400, { error: `invalid entry id: ${id}` })
        return
      }
      const entry = findEntry(id)
      if (entry === undefined) {
        writeJson(res, 404, { error: `unknown entry: ${id}` })
        return
      }
      const guardReason = guardOf(entry, selfId)
      if (guardReason !== undefined) {
        writeJson(res, 409, { error: `entry ${id} is not toggleable (${guardReason})` })
        return
      }
      try {
        const ids = setEntryEnabled(patchPath, id, enabled)
        const row = rowOf(entry, ids, selfId)
        const result: SetEnabledResult = {
          ok: true,
          id,
          enabled,
          managedIds: [...ids].sort(),
        }
        writeJson(res, 200, result)
      } catch (error) {
        writeJson(res, 500, { error: `failed to write patch: ${error instanceof Error ? error.message : String(error)}` })
      }
    },
  })

  return routes
}
