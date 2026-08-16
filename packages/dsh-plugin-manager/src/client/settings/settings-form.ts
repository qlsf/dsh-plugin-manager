/**
 * Self-contained staged form for the plugin-manager settings card (two
 * boolean fields over one settings namespace). Mirrors the family's shared
 * card-form semantics in a minimal slice: edits stage, save writes, and the
 * Host is the only authority on whether a value was accepted.
 */

import type { SettingsScope } from '@deepseek-ai/dsh-client-runtime/client'

/** The two fields this card edits (the namespace's full schema). */
export interface PluginManagerSettings {
  enabled?: boolean
  announceToAgent?: boolean
}

/** One boolean field's render state. */
export interface BooleanFieldState {
  /** Staged or inherited value: true / false / undefined (inherit). */
  value: boolean | undefined
  /** True when the user layer carries an explicit value for this field. */
  overridden: boolean
}

/** Card-level state. */
export interface CardShell {
  available: boolean
  exposed: boolean
  writable: boolean
  dirty: boolean
  saving: boolean
  failed: boolean
}

/** The card's form: staged drafts over one settings scope. */
export class SettingsCardForm {
  private readonly staged = new Map<string, boolean | null>()
  private saving = false
  private failed = false
  private readonly listeners = new Set<() => void>()

  constructor(private readonly scope: SettingsScope<PluginManagerSettings>) {
    scope.subscribe(() => { this.publish() })
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }

  getSnapshot(): { shell: CardShell; enabled: BooleanFieldState; announceToAgent: BooleanFieldState } {
    const snapshot = this.scope.getSnapshot()
    const section = snapshot.value ?? {}
    const staged = this.staged
    const dirty = staged.size > 0
    const field = (name: 'enabled' | 'announceToAgent'): BooleanFieldState => {
      if (staged.has(name)) {
        const value = staged.get(name) ?? undefined
        return { value, overridden: value !== undefined }
      }
      return { value: section[name], overridden: section[name] !== undefined }
    }
    return {
      shell: {
        available: snapshot.status !== 'loading',
        exposed: snapshot.status === 'ready',
        writable: snapshot.writable,
        dirty,
        saving: this.saving,
        failed: this.failed,
      },
      enabled: field('enabled'),
      announceToAgent: field('announceToAgent'),
    }
  }

  /** Stage a value (null = clear the user layer, letting the field inherit). */
  edit(name: keyof PluginManagerSettings, value: boolean | null): void {
    this.staged.set(name, value)
    this.failed = false
    this.publish()
  }

  discard(): void {
    if (this.staged.size === 0 && !this.failed) return
    this.staged.clear()
    this.failed = false
    this.publish()
  }

  async save(): Promise<void> {
    if (this.staged.size === 0 || this.saving) return
    const writes = [...this.staged.entries()]
    this.saving = true
    this.failed = false
    this.publish()
    let landed = true
    for (const [name, value] of writes) {
      const section = this.scope.getSnapshot().value as Record<string, boolean | undefined> | undefined
      if (value === null) {
        await this.scope.unset(name)
        landed = section?.[name] === undefined && landed
      } else {
        await this.scope.set(name, value)
        landed = section?.[name] === value && landed
      }
    }
    if (landed) {
      for (const [name] of writes) this.staged.delete(name)
    }
    this.saving = false
    this.failed = !landed
    this.publish()
  }

  private publish(): void {
    for (const listener of this.listeners) {
      try { listener() } catch (error) { console.error('[dsh-plugin-manager] settings form listener failed:', error) }
    }
  }
}
