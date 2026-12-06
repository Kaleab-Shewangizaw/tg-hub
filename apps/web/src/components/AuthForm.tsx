'use client';

import Link from 'next/link';
import { useActionState, useState, useSyncExternalStore } from 'react';
import type { AuthFormState } from '@/app/actions/auth';
import { Logo } from '@/components/icons';
import { TelegramSignIn } from '@/components/TelegramSignIn';
import { ThemeToggle } from '@/components/ThemeToggle';

interface Props {
  mode: 'sign-in' | 'sign-up';
  action: (prev: AuthFormState, fd: FormData) => Promise<AuthFormState>;
}

const MIN_PASSWORD = 10;
const COLS = 18;
const STREAK = 12;

/** A stable pseudo-random number in [0, 1) for a cell, so server and client agree. */
function noise(i: number, salt = 0) {
  let x = Math.imul(i + 1 + salt * 7919, 374761393);
  x = Math.imul(x ^ (x >>> 13), 1274126177);
  return ((x ^ (x >>> 16)) >>> 0) / 4294967296;
}
/** Mostly mid-blue, with the odd bright day. */
const levelAt = (i: number) => {
  const r = noise(i);
  return r < 0.3 ? 1 : r < 0.65 ? 2 : r < 0.9 ? 3 : 4;
};
/** Sign-in history: posted on about two days in three. */
const historyAt = (i: number) => (noise(i, 1) < 0.35 ? 0 : levelAt(i));

const subscribeNever = () => () => {};
const browserTimeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';

export function AuthForm({ mode, action }: Props) {
  const [state, formAction, pending] = useActionState(action, { error: null });
  const tz = useSyncExternalStore(subscribeNever, browserTimeZone, () => 'UTC');
  const [chars, setChars] = useState(0);
  const [pw, setPw] = useState(0);
  const [showPw, setShowPw] = useState(false);
  // Sign-up leads with Telegram; email is a step away. Sign-in shows both, for accounts made with email.
  const [emailChosen, setEmailChosen] = useState(false);
  const fe = state.fieldErrors ?? {};
  const up = mode === 'sign-up';

  // Every character typed lights a square; deleting takes it back.
  const onInput = (e: React.FormEvent<HTMLFormElement>) => {
    const inputs = Array.from(e.currentTarget.querySelectorAll<HTMLInputElement>('input:not([type=hidden])'));
    setChars(inputs.reduce((n, el) => n + el.value.length, 0));
    setPw(inputs.find((el) => el.name === 'password')?.value.length ?? 0);
  };

  const field = (name: string, label: string, type: string, autoComplete: string, placeholder?: string, extra?: React.ReactNode) => (
    <div className="field">
      <div className="auth-label-row">
        <label htmlFor={name}>{label}</label>
        {name === 'password' && !up ? (
          <Link href="/forgot-password" className="auth-forgot">
            Forgot password?
          </Link>
        ) : null}
      </div>
      <div className="auth-input">
        <input
          id={name}
          name={name}
          type={type}
          className="input"
          autoComplete={autoComplete}
          {...(name === 'name' ? {} : { autoCapitalize: 'none', spellCheck: false })}
          placeholder={placeholder}
          required
          defaultValue={state.values?.[name] ?? ''}
          aria-invalid={fe[name] ? true : undefined}
          aria-describedby={[fe[name] ? `${name}-err` : '', name === 'password' && up ? 'password-hint' : ''].filter(Boolean).join(' ') || undefined}
        />
        {extra}
      </div>
      {fe[name] ? (
        <span id={`${name}-err`} className="err">
          {fe[name]}
        </span>
      ) : null}
    </div>
  );

  const pwToggle = (
    <button type="button" className="auth-peek" onClick={() => setShowPw((v) => !v)} aria-pressed={showPw} aria-label={showPw ? 'Hide password' : 'Show password'}>
      {showPw ? 'Hide' : 'Show'}
    </button>
  );

  const left = Math.max(0, MIN_PASSWORD - pw);

  return (
    <div className="auth-split">
      <div className="auth-pane">
        <header className="auth-top">
          <Link href="/" className="brand" aria-label="Tally home">
            <Logo /> Tally
          </Link>
          <ThemeToggle />
        </header>

        <div className="auth-main">
          <div className="auth-strip" aria-hidden>
            {Array.from({ length: 21 }, (_, i) => (
              <span key={i} className={`auth-sq ${i < chars || pending ? `lv${levelAt(i)} is-on` : ''}`} />
            ))}
          </div>

          <div className="auth-head">
            <h1>{up ? 'Start your year' : 'Welcome back'}</h1>
            <p>{up ? 'Sign up with Telegram in a few seconds, then connect your channel.' : 'Sign in to see how your channel is doing.'}</p>
          </div>

          <TelegramSignIn timeZone={tz} label={up ? 'Sign up with Telegram' : 'Continue with Telegram'} />
          <p className="auth-tg-note">Tally gets your Telegram name and @username. Never your phone number, contacts or chats.</p>

          <div className="auth-or" aria-hidden>
            <span>{up ? 'or' : 'or use email'}</span>
          </div>

          {up && !emailChosen ? (
            <button type="button" className="btn btn-ghost btn-lg auth-email-choice" onClick={() => setEmailChosen(true)}>
              Sign up with email
            </button>
          ) : (
            <form action={formAction} className="auth-form" onInput={onInput} noValidate>
              {state.error && !Object.keys(fe).length ? (
                <p className="alert" role="alert">
                  {state.error}
                </p>
              ) : null}
              {up ? field('name', 'Name', 'text', 'name', 'Your name') : null}
              {up ? field('email', 'Email', 'email', 'email', 'you@example.com') : field('login', 'Email or Telegram username', 'text', 'username', 'you@example.com or @username')}
              {field('password', 'Password', showPw ? 'text' : 'password', up ? 'new-password' : 'current-password', up ? `At least ${MIN_PASSWORD} characters` : undefined, pwToggle)}
              {up ? (
                <div id="password-hint" className={`auth-meter ${left === 0 ? 'is-ok' : ''}`}>
                  <span className="auth-meter-sq" aria-hidden>
                    {Array.from({ length: MIN_PASSWORD }, (_, i) => (
                      <i key={i} className={i < pw ? 'on' : ''} />
                    ))}
                  </span>
                  <span>{left === 0 ? 'Long enough' : pw === 0 ? `${MIN_PASSWORD} characters or more` : `${left} more`}</span>
                </div>
              ) : null}
              {up ? <input type="hidden" name="timeZone" value={tz} /> : null}
              <button className="btn btn-lg" type="submit" disabled={pending}>
                {pending ? 'One moment…' : up ? 'Create account' : 'Sign in'}
              </button>
              {up ? (
                <p className="auth-legal">
                  You’ll link Telegram later to like, star and follow. By creating an account you agree to the <Link href="/terms">Terms</Link> and <Link href="/privacy">Privacy Policy</Link>.
                </p>
              ) : null}
            </form>
          )}

          <p className="auth-alt">
            {up ? (
              <>
                Already have an account? <Link href="/sign-in">Sign in</Link>
              </>
            ) : (
              <>
                New to Tally? <Link href="/sign-up">Create an account</Link>
              </>
            )}
          </p>
        </div>

        <footer className="auth-foot">
          <span className="auth-foot-links">
            Not affiliated with Telegram. <Link href="/privacy">Privacy</Link> <Link href="/terms">Terms</Link>
          </span>
        </footer>
      </div>

      <Showcase up={up} chars={chars} pending={pending} />
    </div>
  );
}

function Showcase({ up, chars, pending }: { up: boolean; chars: number; pending: boolean }) {
  // Sign-up starts from an empty year. Sign-in shows a history with this week left to fill.
  const total = COLS * 7;
  const start = up ? 0 : (COLS - 1) * 7;
  const lit = pending ? total : start + chars;

  return (
    <aside className="auth-show" aria-hidden>
      <div className="auth-show-inner">
        <span className={`auth-sticker ${up ? 'is-day' : ''}`}>{up ? 'Day 1' : `${STREAK} week streak`}</span>
        <p className="auth-show-title">{up ? 'Every character you type is a square.' : 'Your squares are waiting.'}</p>
        <p className="auth-show-sub">{up ? 'Once your channel is connected, every post will be one too.' : 'Type to fill in this week.'}</p>
        <div className="auth-grid" style={{ ['--cols' as string]: COLS }}>
          {Array.from({ length: total }, (_, i) => {
            const hist = !up && i < start;
            const on = hist ? historyAt(i) > 0 : i < lit;
            const lv = hist ? historyAt(i) : levelAt(i);
            return <span key={i} className={`auth-sq ${hist ? `lv${lv}` : on ? `lv${lv} is-on` : ''} ${!hist && i === lit - 1 && !pending ? 'is-new' : ''}`} style={pending && !hist ? { ['--k' as string]: i % 7 + Math.floor(i / 7) } : undefined} />;
          })}
        </div>
        <p className="auth-show-count mono">
          {up ? (
            <>
              {Math.min(lit, total)}
              <span> / {total} squares</span>
            </>
          ) : (
            <>
              {Math.min(Math.max(0, lit - start), 7)}
              <span> / 7 this week</span>
            </>
          )}
        </p>
      </div>
    </aside>
  );
}
