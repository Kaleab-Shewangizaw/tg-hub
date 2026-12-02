'use client';

import { useEffect, useState, useTransition } from 'react';
import { startTelegramLoginAction } from '@/app/actions/telegramLogin';
import { IconTelegram } from './icons';

type Phase =
  | { k: 'idle' }
  | { k: 'waiting'; url: string; opened: boolean }
  | { k: 'done' }
  | { k: 'error'; message: string };

const POLL_MS = 2000;

/**
 * "Continue with Telegram": get a link to the Tally bot, confirm there, and
 * this page signs in by itself (it polls until the bot says yes).
 */
export function TelegramSignIn({ timeZone, label = 'Continue with Telegram' }: { timeZone: string; label?: string }) {
  const [phase, setPhase] = useState<Phase>({ k: 'idle' });
  const [pending, start] = useTransition();

  const begin = () =>
    start(async () => {
      const r = await startTelegramLoginAction(timeZone);
      setPhase(r.ok ? { k: 'waiting', url: r.url, opened: false } : { k: 'error', message: r.error });
    });

  const waiting = phase.k === 'waiting';
  useEffect(() => {
    if (!waiting) return;
    let stop = false;
    const tick = async () => {
      if (stop) return;
      try {
        const res = await fetch('/api/auth/telegram', { cache: 'no-store' });
        const r = (await res.json()) as { status: string; next?: string };
        if (stop) return;
        if (r.status === 'signed-in') {
          setPhase({ k: 'done' });
          window.location.assign(r.next ?? '/dashboard');
          return;
        }
        if (r.status === 'expired') return setPhase({ k: 'error', message: 'That sign-in link expired. Try again.' });
        if (r.status === 'cancelled') return setPhase({ k: 'error', message: 'Sign-in was cancelled in Telegram.' });
        if (r.status === 'opened') setPhase((p) => (p.k === 'waiting' && !p.opened ? { ...p, opened: true } : p));
      } catch {
        // Offline for a moment: keep trying.
      }
      timer = setTimeout(tick, POLL_MS);
    };
    let timer = setTimeout(tick, POLL_MS);
    return () => {
      stop = true;
      clearTimeout(timer);
    };
  }, [waiting]);

  if (phase.k === 'waiting' || phase.k === 'done') {
    return (
      <div className="tg-login is-waiting" role="status" aria-live="polite">
        <span className="tg-login-icon" aria-hidden>
          <IconTelegram size={20} />
        </span>
        <div className="tg-login-text">
          {phase.k === 'done' ? (
            <p className="tg-login-title">Signed in. Taking you to Tally…</p>
          ) : (
            <>
              <p className="tg-login-title">{phase.opened ? 'Now press Confirm in Telegram' : 'Open the Tally bot and press Start'}</p>
              <p className="tg-login-sub">
                <span className="tg-login-dots" aria-hidden>
                  <i />
                  <i />
                  <i />
                </span>
                This page continues by itself once you confirm.
              </p>
            </>
          )}
        </div>
        {phase.k === 'waiting' ? (
          <div className="tg-login-actions">
            <a className="btn btn-tg" href={phase.url} target="_blank" rel="noopener noreferrer">
              Open Telegram
            </a>
            <button type="button" className="btn-text small" onClick={() => setPhase({ k: 'idle' })}>
              Cancel
            </button>
          </div>
        ) : null}
      </div>
    );
  }

  return (
    <div className="tg-login-start">
      <button type="button" className="btn btn-lg btn-tg" onClick={begin} disabled={pending}>
        <IconTelegram size={18} /> {pending ? 'One moment…' : label}
      </button>
      {phase.k === 'error' ? (
        <p className="err" role="alert">
          {phase.message}
        </p>
      ) : null}
    </div>
  );
}
