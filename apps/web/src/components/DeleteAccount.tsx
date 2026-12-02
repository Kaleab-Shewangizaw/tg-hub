'use client';

import { useActionState } from 'react';
import { deleteAccountAction, type DeleteAccountState } from '@/app/actions/settings';

/**
 * Settings → Delete account. Folded away behind a button, then asks for the
 * handle (and the password, when the account has one) before anything goes.
 */
export function DeleteAccount({ handle, hasPassword, channels }: { handle: string; hasPassword: boolean; channels: number }) {
  const [state, action, pending] = useActionState<DeleteAccountState, FormData>(deleteAccountAction, { error: null });
  return (
    <section className="set-section" id="delete" aria-labelledby="del-h">
      <div className="set-section-head">
        <h2 id="del-h" className="set-section-title">
          Delete account
        </h2>
        <p className="set-section-desc">
          Permanently removes your account and profile
          {channels > 0 ? `, your ${channels === 1 ? 'channel' : `${channels} channels`} and every post Tally tracked for ${channels === 1 ? 'it' : 'them'}` : ''}, your followers, follows and stars. This can’t be undone.
        </p>
      </div>
      <details className="set-card del-card" open={state.error ? true : undefined}>
        <summary className="btn btn-sm btn-danger del-open">Delete my account…</summary>
        <form action={action} className="del-form">
          <div className="set-row">
            <div className="set-row-text">
              <label htmlFor="del-confirm">
                Type <strong className="mono">{handle}</strong> to confirm
              </label>
            </div>
            <div className="set-field">
              <input id="del-confirm" name="confirm" className="input" autoComplete="off" autoCapitalize="none" spellCheck={false} placeholder={handle} required aria-invalid={state.field === 'confirm' ? true : undefined} />
              {state.field === 'confirm' ? <span className="err">{state.error}</span> : null}
            </div>
          </div>
          {hasPassword ? (
            <div className="set-row">
              <div className="set-row-text">
                <label htmlFor="del-password">Your password</label>
              </div>
              <div className="set-field">
                <input id="del-password" name="password" type="password" className="input" autoComplete="current-password" required aria-invalid={state.field === 'password' ? true : undefined} />
                {state.field === 'password' ? <span className="err">{state.error}</span> : null}
              </div>
            </div>
          ) : null}
          <div className="set-row set-row-end">
            {state.error && !state.field ? (
              <span className="err" role="alert">
                {state.error}
              </span>
            ) : null}
            <button className="btn btn-sm btn-danger" type="submit" disabled={pending}>
              {pending ? 'Deleting…' : 'Delete my account forever'}
            </button>
          </div>
        </form>
      </details>
    </section>
  );
}
