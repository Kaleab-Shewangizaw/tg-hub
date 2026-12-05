'use client';

import { useOptimistic, useTransition } from 'react';
import { setChannelHiddenAction } from '@/app/actions/channels';
import { IconGlobe, IconLock } from './icons';

/**
 * Who can see a channel on Tally: everyone (its page, the owner's profile,
 * Explore, feeds), or only the people who run it. Telegram's own privacy is
 * a separate thing; this only changes what Tally shows.
 */
export function ChannelVisibility({ channelId, hidden }: { channelId: string; hidden: boolean }) {
  const [shown, setShown] = useOptimistic(hidden);
  const [pending, start] = useTransition();
  const choose = (next: boolean) => {
    if (next === shown) return;
    start(async () => {
      setShown(next);
      await setChannelHiddenAction(channelId, next);
    });
  };
  return (
    <div className="ch-vis" role="radiogroup" aria-label="Who can see this channel on Tally" aria-busy={pending || undefined}>
      <button type="button" role="radio" aria-checked={!shown} className="ch-vis-opt" onClick={() => choose(false)} title="Its page, your profile, Explore and feeds">
        <IconGlobe size={14} /> Everyone
      </button>
      <button type="button" role="radio" aria-checked={shown} className="ch-vis-opt" onClick={() => choose(true)} title="Only you and the channel’s admins on Tally">
        <IconLock size={12} /> Only you
      </button>
    </div>
  );
}

/** Marks a hidden channel for the people who can still see it. */
export function HiddenChip() {
  return (
    <span className="chip ch-hidden-chip" title="Hidden on Tally: only you and the channel’s admins see it">
      <IconLock size={12} /> Only you
    </span>
  );
}
