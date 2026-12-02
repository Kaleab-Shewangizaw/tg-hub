'use client';

import { useActionState } from 'react';
import { saveCreatorLinkAction, type CreatorLinkState } from '@/app/actions/admin';

/** Admin → Overview: one of the creator's links (`which`: the "Built by" credit, or "contact … here"). */
export function CreatorLinkForm({ which, label, hint, current, isDefault }: { which: 'builtBy' | 'contact'; label: string; hint: string; current: string; isDefault: boolean }) {
  const [state, action, pending] = useActionState<CreatorLinkState, FormData>(saveCreatorLinkAction, { ok: false, message: null, error: null });
  return (
    <form action={action} className="adm-form">
      <input type="hidden" name="which" value={which} />
      <label htmlFor={`link-${which}`} className="adm-action-title">
        {label}
      </label>
      <span className="small muted">{hint}</span>
      <div className="row-form">
        <input id={`link-${which}`} name="url" type="url" className="input mono" defaultValue={current} placeholder="https://" required />
        <button type="submit" className="btn btn-sm" disabled={pending}>
          {pending ? 'Saving…' : 'Save'}
        </button>
        {!isDefault ? (
          <button type="submit" name="intent" value="reset" className="btn btn-sm btn-ghost" formNoValidate disabled={pending}>
            Reset
          </button>
        ) : null}
      </div>
      {state.error ? (
        <p className="err small" role="alert">
          {state.error}
        </p>
      ) : state.ok && state.message ? (
        <p className="small saved-note" role="status">
          {state.message}
        </p>
      ) : null}
    </form>
  );
}
