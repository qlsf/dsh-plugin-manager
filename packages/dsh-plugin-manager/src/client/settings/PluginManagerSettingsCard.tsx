/**
 * The plugin-manager settings card: master switch + system-prompt
 * announcement flag. Registers into the `web-ui.plugin.item` slot the
 * web-ui plugin-configuration group renders, bound to the
 * `dsh-plugin-manager` settings namespace (host schema: Config).
 */

import { useState, type ReactNode } from 'react'
import type { InjectFace, PropsLocale } from '@deepseek-ai/dsh-client-ui-slots'
import { createSnapshotStore, type SnapshotStore } from '@deepseek-ai/dsh-client-runtime/client'
import { makeT, type PluginManagerKey } from '../locales.ts'
import {
  SettingsCardForm,
  type PluginManagerSettings,
} from './settings-form.ts'
import type { SettingsScope } from '@deepseek-ai/dsh-client-runtime/client'
import css from './settings-card.module.css'

/** Card snapshot type. */
export type { PluginManagerSettings } from './settings-form.ts'

/** Card snapshot type. */
export type PluginManagerSettingsCardState = ReturnType<SettingsCardForm['getSnapshot']>

/** The registration-side face the card's slot entry injects. */
export interface PluginManagerSettingsCardFace {
  hooks: {
    pluginManagerSettingsCard: SnapshotStore<PluginManagerSettingsCardState>
  }
  edit: (name: 'enabled' | 'announceToAgent', value: boolean | null) => void
  save: () => void
  discard: () => void
}

/** Bridges the `dsh-plugin-manager` scope onto the card's staged form. */
export class PluginManagerSettingsCardController {
  readonly form: SettingsCardForm

  constructor(scope: SettingsScope<PluginManagerSettings>) {
    this.form = new SettingsCardForm(scope)
  }

  inject(): PluginManagerSettingsCardFace {
    const form = this.form
    const store: SnapshotStore<PluginManagerSettingsCardState> = createSnapshotStore(form.getSnapshot())
    form.subscribe(() => { store.set(form.getSnapshot()) })
    return {
      hooks: { pluginManagerSettingsCard: store },
      edit: (name, value) => { form.edit(name, value) },
      save: () => { void form.save() },
      discard: () => { form.discard() },
    }
  }
}

/** Props the renderer binds for the card. */
export type PluginManagerSettingsCardProps =
  InjectFace<PluginManagerSettingsCardFace>
  & PropsLocale<'plugin-manager'>

/** One boolean tri-state row (on/off/inherit). */
interface BooleanRowProps {
  id: string
  label: string
  hint: string
  value: boolean | undefined
  disabled: boolean
  onEdit: (value: boolean | null) => void
  t: ReturnType<typeof makeT>
}

function BooleanRow({ id, label, hint, value, disabled, onEdit, t }: BooleanRowProps): ReactNode {
  return (
    <div className={css.field}>
      <label className={css.fieldLabel} htmlFor={id}>
        <span className={css.fieldName}>{label}</span>
        <span className={css.fieldHint}>{hint}</span>
      </label>
      <div className={css.triState} role="group" aria-label={label}>
        <button
          type="button"
          data-active={value === undefined ? 'true' : undefined}
          title={t('settings.inherit')}
          disabled={disabled}
          onClick={() => { onEdit(null) }}
        >
          {t('settings.inherit')}
        </button>
        <button
          type="button"
          data-active={value === true ? 'true' : undefined}
          title={t('settings.on')}
          disabled={disabled}
          onClick={() => { onEdit(true) }}
        >
          {t('settings.on')}
        </button>
        <button
          type="button"
          data-active={value === false ? 'true' : undefined}
          title={t('settings.off')}
          disabled={disabled}
          onClick={() => { onEdit(false) }}
        >
          {t('settings.off')}
        </button>
      </div>
    </div>
  )
}

/**
 * Render the plugin-manager settings card.
 * @param props - locale copy, the card snapshot, and its form actions.
 * @returns the card, or nothing while the namespace is still loading.
 */
export function PluginManagerSettingsCard(props: PluginManagerSettingsCardProps): ReactNode {
  const { t: propsT } = props
  const t = makeT()
  const state = props.usePluginManagerSettingsCard(snapshot => snapshot)
  const [open, setOpen] = useState(false)
  if (!state.shell.available) return null
  const title = propsT('settings.title' as PluginManagerKey)
  const description = propsT('settings.description' as PluginManagerKey)
  const disabled = !state.shell.writable
  const cardClass = open ? `${css.card} ${css.cardOpen}` : css.card

  if (!state.shell.exposed) {
    return (
      <li className={cardClass}>
        <button
          type="button"
          className={css.header}
          aria-expanded={open}
          onClick={() => { setOpen(!open) }}
        >
          <span className={css.headText}>
            <span className={css.name}>{title}</span>
            <span className={css.description}>{description}</span>
          </span>
        </button>
        {open ? <div className={css.body}><p className={css.notExposed}>{t('settings.notExposed')}</p></div> : null}
      </li>
    )
  }

  return (
    <li className={cardClass}>
      <button
        type="button"
        className={css.header}
        aria-expanded={open}
        onClick={() => { setOpen(!open) }}
      >
        <span className={css.headText}>
          <span className={css.name}>{title}</span>
          <span className={css.description}>{description}</span>
        </span>
        {state.shell.dirty ? <span className={css.pending}>{t('settings.unsaved')}</span> : null}
      </button>
      {open ? (
        <div className={css.body}>
          {disabled ? <p className={css.notExposed}>{t('settings.readOnly')}</p> : null}
          {state.shell.failed ? <p className={css.saveFailed}>{t('settings.saveFailed')}</p> : null}
          <BooleanRow
            id="pm-settings-enabled"
            label={t('settings.enabled')}
            hint={t('settings.enabledHint')}
            value={state.enabled.value}
            disabled={disabled || state.shell.saving}
            onEdit={value => { props.edit('enabled', value) }}
            t={t}
          />
          <BooleanRow
            id="pm-settings-announce"
            label={t('settings.announceToAgent')}
            hint={t('settings.announceToAgentHint')}
            value={state.announceToAgent.value}
            disabled={disabled || state.shell.saving}
            onEdit={value => { props.edit('announceToAgent', value) }}
            t={t}
          />
          <div className={css.actions}>
            <button
              type="button"
              className={css.discard}
              disabled={!state.shell.dirty || state.shell.saving}
              onClick={() => { props.discard() }}
            >
              {t('settings.discard')}
            </button>
            <button
              type="button"
              className={css.save}
              disabled={!state.shell.dirty || state.shell.saving}
              onClick={() => { props.save() }}
            >
              {state.shell.saving ? t('settings.saving') : t('settings.save')}
            </button>
          </div>
        </div>
      ) : null}
    </li>
  )
}
