'use client';

import Link from 'next/link';
import { useActionState, useState } from 'react';
import { passwordResetAction, type ResetFormState } from '@/app/actions/passwordReset';
import { IconTelegram, Logo } from './icons';
import { MadeBy } from './MadeBy';
import { ThemeToggle } from './ThemeToggle';

const MIN_PASSWORD = 10;

/** Forgot password: email → a 6-digit code from the Tally bot → a new password. */
export function PasswordResetForm() {
  const [state, action, pending] = useActionState<ResetFormState, FormData>(passwordResetAction, { step: 'email', email: '', error: null });
  const [showPw, setShowPw] = useState(false);
  const codeStep = state.step === 'code';

  return (
    <div className="auth-single">
      <div className="auth-pane">
        <header className="auth-top">
          <Link href="/" className="brand" aria-label="Tally home">
            <Logo /> Tally
          </Link>
          <ThemeToggle />
        </header>

        <div className="auth-main">
          <div className="auth-head">
            <h1>{codeStep ? 'Check Telegram' : 'Reset your password'}</h1>
            <p>
              {codeStep ? (
                <>
                  If <b>{state.email}</b> has a Tally account linked to Telegram, the Tally bot just sent you a 6-digit code.
                </>
              ) : (
                'Tally sends reset codes through its Telegram bot, to the Telegram account linked to your Tally account.'
              )}
            </p>
          </div>

          <form action={action} className="auth-form" noValidate>
            {state.error && !state.field ? (
              <p className="alert" role="alert">
                {state.error}
              </p>
            ) : null}
            {state.notice ? (
              <p className="reset-notice" role="status">
                {state.notice}
              </p>
            ) : null}

            {codeStep ? (
              <>
                <div className="field">
                  <label htmlFor="code">Code from the Tally bot</label>
                  <input
                    id="code"
                    name="code"
                    className="input reset-code mono"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    pattern="[0-9]*"
                    maxLength={6}
                    placeholder="123456"
                    required
                    autoFocus
                    aria-invalid={state.field === 'code' ? true : undefined}
                    aria-describedby={state.field === 'code' ? 'code-err' : undefined}
                  />
                  {state.field === 'code' ? (
                    <span id="code-err" className="err">
                      {state.error}
                    </span>
                  ) : null}
                </div>
                <div className="field">
                  <label htmlFor="password">New password</label>
                  <div className="auth-input">
                    <input
                      id="password"
                      name="password"
                      type={showPw ? 'text' : 'password'}
                      className="input"
                      autoComplete="new-password"
                      placeholder={`At least ${MIN_PASSWORD} characters`}
                      required
                      aria-invalid={state.field === 'password' ? true : undefined}
                      aria-describedby={state.field === 'password' ? 'password-err' : undefined}
                    />
                    <button type="button" className="auth-peek" onClick={() => setShowPw((v) => !v)} aria-pressed={showPw} aria-label={showPw ? 'Hide password' : 'Show password'}>
                      {showPw ? 'Hide' : 'Show'}
                    </button>
                  </div>
                  {state.field === 'password' ? (
                    <span id="password-err" className="err">
                      {state.error}
                    </span>
                  ) : null}
                </div>
                <button className="btn btn-accent btn-lg" type="submit" name="intent" value="reset" disabled={pending}>
                  {pending ? 'One moment…' : 'Set new password and sign in'}
                </button>
                <p className="reset-meta">
                  No message?{' '}
                  <button type="submit" name="intent" value="resend" className="btn-text" disabled={pending} formNoValidate>
                    Send a new code
                  </button>
                </p>
              </>
            ) : (
              <>
                <div className="field">
                  <label htmlFor="email">Email</label>
                  <input id="email" name="email" type="email" className="input" autoComplete="email" placeholder="you@example.com" required defaultValue={state.email} autoFocus />
                </div>
                <button className="btn btn-accent btn-lg" type="submit" name="intent" value="request" disabled={pending}>
                  <IconTelegram size={16} /> {pending ? 'Sending…' : 'Send a code to Telegram'}
                </button>
              </>
            )}
          </form>

          <div className="reset-help">
            <p>
              <b>Linked to Telegram?</b> You can skip this: <Link href="/sign-in">sign in with Telegram</Link> instead.
            </p>
            <p>
              <b>Not linked?</b> The bot can’t reach you, so ask the site admin to help you get back in.
            </p>
          </div>

          <p className="auth-alt">
            Remembered it? <Link href="/sign-in">Sign in</Link>
          </p>
        </div>

        <footer className="auth-foot">
          <span className="auth-foot-links">
            Not affiliated with Telegram. <Link href="/privacy">Privacy</Link> <Link href="/terms">Terms</Link>
          </span>
          <MadeBy />
        </footer>
      </div>
    </div>
  );
}
