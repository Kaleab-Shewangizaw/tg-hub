'use client';

import { useActionState } from 'react';
import { saveCreatorLinkAction, type CreatorLinkState } from '@/app/actions/admin';

/** Admin → Overview: where the "Built by" credit and the creator's name link to. */
export function CreatorLinkForm({ current, isDefault }: { current: string; isDefault: boolean }) {
  const [state, action, pending] = useActionState<CreatorLinkState, FormData>(saveCreatorLinkAction, { ok: false, message: null, error: null });
  return (
    <form action={action} className="adm-form">
      <div className="row-form">
        <input name="url" type="url" className="input mono" defaultValue={current} placeholder="https://" aria-label="Creator link" required />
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
