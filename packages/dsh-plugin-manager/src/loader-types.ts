/**
 * Structural Loader surface the manager reads (ctx.loader from the live
 * harness): deliberately dependency-free so this package never imports the
 * loader's npm package — the host's real Loader satisfies it structurally.
 */

/** One loader entry, narrowed to the fields the manager consumes. */
export interface EntryLike {
  /** Full entry id, namespaced with `:` when the entry lives in a nested tree. */
  readonly id: string
  readonly options: {
    /** Leaf id inside the owning tree. */
    readonly id: string
    /** Module specifier imported by the entry. */
    readonly name: string
    /** Marks this entry as a nested group. */
    readonly group?: boolean | null
  }
  /** True when this entry or any owning parent entry is disabled. */
  readonly disabled: boolean
  /** Root Fiber, or undefined when the entry has no live root Fiber. */
  readonly fiber?: { readonly state: number } | undefined
  /** Nested entry tree mounted under this entry (a group container row). */
  readonly subtree?: unknown
}

/** The loader service face the inventory walk consumes. */
export interface LoaderLike {
  entries(): Iterable<EntryLike>
}

declare module '@deepseek-ai/cordis' {
  interface Context {
    /** The host Loader (always provided by the harness). */
    loader?: LoaderLike
  }

  interface Fiber {
    /** The loader entry owning this fiber (set by the harness loader). */
    entry?: { readonly id: string; readonly options: { readonly id: string } } | undefined
  }
}
