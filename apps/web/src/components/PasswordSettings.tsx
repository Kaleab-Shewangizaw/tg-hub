'use client';

import { useActionState, useState } from 'react';
import { setPasswordAction, type PasswordFormState } from '@/app/actions/settings';

/**
 * Settings → Password. Accounts made with Telegram start without one; setting
 * it lets them sign in with their Telegram @username and password as well.
 */
export function PasswordSettings({ hasPassword, hasEmail, telegramUsername }: { hasPassword: boolean; hasEmail: boolean; telegramUsername: string | null }) {
  const [state, action, pending] = useActionState<PasswordFormState, FormData>(setPasswordAction, { ok: false, error: null });
  const [show, setShow] = useState(false);
  // Once set, the form switches to "change" (the page refreshes with hasPassword).
  const names = [hasEmail ? 'your email' : null, telegramUsername ? `@${telegramUsername}` : null].filter(Boolean).join(' or ');
  const desc = hasPassword
    ? names
      ? `Sign in with ${names} and this password.`
      : 'To sign in with your password, give your Telegram account a public @username. Until then, use Continue with Telegram.'
    : telegramUsername
      ? `You signed up with Telegram. Set a password to also sign in with @${telegramUsername} and a password.`
      : 'You signed up with Telegram. To sign in with a password too, give your Telegram account a public @username, then set one here.';

  return (
    <section className="set-section" id="password" aria-labelledby="pw-h">
      <div className="set-section-head">
        <h2 id="pw-h" className="set-section-title">
          Password
        </h2>
        <p className="set-section-desc">{desc}</p>
      </div>
      <form action={action} className="set-card">
        {hasPassword ? (
          <div className="set-row">
            <div className="set-row-text">
              <label htmlFor="pw-current">Current password</label>
            </div>
            <div className="set-field">
              <input id="pw-current" name="current" type={show ? 'text' : 'password'} className="input" autoComplete="current-password" required aria-invalid={state.field === 'current' ? true : undefined} />
              {state.field === 'current' ? <span className="err">{state.error}</span> : null}
            </div>
          </div>
        ) : null}
        <div className="set-row">
          <div className="set-row-text">
            <label htmlFor="pw-new">{hasPassword ? 'New password' : 'Password'}</label>
            <span className="hint">At least 10 characters. Signs you out on your other devices.</span>
          </div>
          <div className="set-field">
            <input id="pw-new" name="password" type={show ? 'text' : 'password'} className="input" autoComplete="new-password" minLength={10} maxLength={200} required aria-invalid={state.field === 'password' ? true : undefined} />
            {state.field === 'password' ? <span className="err">{state.error}</span> : null}
          </div>
        </div>
        <div className="set-row set-row-end">
          {state.ok && !pending ? (
            <span className="small saved-note" role="status">
              Password saved
            </span>
          ) : null}
          {state.error && !state.field ? (
            <span className="err" role="alert">
              {state.error}
            </span>
          ) : null}
          <button type="button" className="btn btn-sm btn-ghost" onClick={() => setShow((v) => !v)} aria-pressed={show}>
            {show ? 'Hide' : 'Show'}
          </button>
          <button className="btn btn-sm" type="submit" disabled={pending}>
            {pending ? 'Saving…' : hasPassword ? 'Change password' : 'Set password'}
          </button>
        </div>
      </form>
    </section>
  );
}
