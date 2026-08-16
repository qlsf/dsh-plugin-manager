/**
 * Browser-side API client for the /api/dsh-plugin-manager route family.
 * The only data access path the panel uses — plain same-origin fetch.
 */

import {
  PM_API,
  type PluginManagerMeta,
  type PluginManagerSnapshot,
  type SetEnabledResult,
} from '../protocol.ts'

/** Error carrying the route's JSON error message. */
export class PmApiError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'PmApiError'
  }
}

/** Parse a JSON response or throw an PmApiError. */
async function readJson<T>(response: Response): Promise<T> {
  let body: unknown
  try {
    body = await response.json()
  } catch {
    throw new PmApiError(`HTTP ${response.status}: invalid JSON response`)
  }
  if (!response.ok) {
    const message = typeof body === 'object' && body !== null && typeof (body as { error?: unknown }).error === 'string'
      ? (body as { error: string }).error
      : `HTTP ${response.status}`
    throw new PmApiError(message)
  }
  return body as T
}

/** The panel's only data entry point. */
export class PluginManagerApi {
  async list(): Promise<PluginManagerSnapshot> {
    const response = await fetch(PM_API.list)
    return readJson<PluginManagerSnapshot>(response)
  }

  async meta(): Promise<PluginManagerMeta> {
    const response = await fetch(PM_API.meta)
    return readJson<PluginManagerMeta>(response)
  }

  async setEnabled(id: string, enabled: boolean): Promise<SetEnabledResult> {
    const response = await fetch(PM_API.setEnabled, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ id, enabled } satisfies { id: string; enabled: boolean }),
    })
    return readJson<SetEnabledResult>(response)
  }
}
