'use client';

import { useEffect, useRef, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { LinkTelegram } from './ChannelForms';
import { IconTelegram, IconX } from './icons';

/**
 * Liking, starring and following need a linked Telegram account, so each
 * person counts once (see canEngage on the server). For a signed-in account
 * without one, the site shell mounts <TelegramGate>; the buttons then ask
 * `telegramNeeded()` before acting, and it opens this prompt instead: what
 * linking is for, what Tally gets from Telegram and what it never sees.
 */

export type GateReason = 'like' | 'save' | 'star' | 'follow' | 'general';

let required = false;
let reason: GateReason | null = null;
const listeners = new Set<() => void>();
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};
const setReason = (r: GateReason | null) => {
  reason = r;
  listeners.forEach((l) => l());
};

/** Opens the prompt. */
export function openTelegramPrompt(why: GateReason = 'general') {
  setReason(why);
}

/** Before a like, star or follow: true, with the prompt opened, when this account still has to link Telegram. */
export function telegramNeeded(why: GateReason): boolean {
  if (!required) return false;
  setReason(why);
  return true;
}

const TITLES: Record<GateReason, string> = {
  like: 'Link Telegram to like posts',
  save: 'Link Telegram to save posts',
  star: 'Link Telegram to star channels',
  follow: 'Link Telegram to follow people',
  general: 'Link your Telegram account',
};

export function TelegramGate({ mode }: { mode: 'live' | 'development' }) {
  const why = useSyncExternalStore(subscribe, () => reason, () => null);
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    required = true;
    return () => {
      required = false;
    };
  }, []);

  useEffect(() => {
    const el = ref.current;
    if (why && el && !el.open) el.showModal();
  }, [why]);

  if (!why) return null;
  const close = () => ref.current?.close();
  return createPortal(
    <dialog ref={ref} className="pcard-dialog tg-gate" onClose={() => setReason(null)} onClick={(e) => e.target === e.currentTarget && close()} aria-labelledby="tg-gate-title">
      <div className="pcard-head">
        <h2 id="tg-gate-title">{TITLES[why]}</h2>
        <button type="button" className="pcard-close" onClick={close} aria-label="Close">
          <IconX size={18} />
        </button>
      </div>
      <p className="tg-gate-lead">
        <span className="tg-gate-icon" aria-hidden>
          <IconTelegram size={20} />
        </span>
        Likes, saves, stars and follows on Tally come from real people: each Telegram account links to one Tally account, so everyone counts once.
      </p>
      <ul className="tg-gate-facts">
        <li>
          Tally gets your Telegram <b>name</b> and <b>@username</b>, nothing more.
        </li>
        <li>
          It never sees your <b>phone number</b>, contacts or chats.
        </li>
        <li>The Tally bot only messages you about your account, and you can turn that off in Settings.</li>
      </ul>
      <LinkTelegram mode={mode} linked={false} />
      <button type="button" className="btn-text small tg-gate-later" onClick={close}>
        Not now
      </button>
    </dialog>,
    document.body,
  );
}

/** A button that opens the prompt (the dashboard's banner). */
export function LinkTelegramButton({ className = 'btn btn-accent btn-sm' }: { className?: string }) {
  return (
    <button type="button" className={className} onClick={() => openTelegramPrompt('general')}>
      <IconTelegram size={15} /> Link Telegram
    </button>
  );
}
