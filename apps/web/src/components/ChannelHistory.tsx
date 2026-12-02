'use client';

import { useRouter } from 'next/navigation';
import { useActionState, useEffect } from 'react';
import { useFormStatus } from 'react-dom';
import { fetchHistoryAction } from '@/app/actions/channels';
import type { HistoryStatus } from '@/server/history';

/**
 * A channel's past posts: fetched automatically when the channel connects,
 * with a button to fetch again. While a fetch runs, the page refreshes every
 * couple of seconds so the count climbs.
 */
export function ChannelHistory({
  channelId,
  status,
  unavailable,
  waitMinutes,
}: {
  channelId: string;
  status: HistoryStatus | null;
  unavailable: string | null;
  /** Minutes until the channel may be fetched again (cooldown), or null. */
  waitMinutes: number | null;
}) {
  const router = useRouter();
  const [state, action] = useActionState(fetchHistoryAction, { error: null });
  const running = status?.state === 'running';

  useEffect(() => {
    if (!running) return;
    const id = window.setInterval(() => router.refresh(), 2000);
    return () => window.clearInterval(id);
  }, [running, router]);

  const n = (x: number) => x.toLocaleString('en-US');
  let title: string;
  let detail: string;
  if (running) {
    title = 'Fetching past posts…';
    detail = `${n(status.found)} found so far`;
  } else if (status?.state === 'done') {
    title = `${n(status.found)} past post${status.found === 1 ? '' : 's'} on record`;
    detail = status.added ? `${n(status.added)} added from before the bot joined` : 'Nothing new since the last fetch';
  } else if (status?.state === 'error') {
    title = 'Couldn’t fetch past posts';
    detail = status.error ?? 'Something went wrong.';
  } else if (unavailable) {
    title = 'Only new posts are tracked';
    detail = unavailable;
  } else {
    title = 'Past posts not fetched yet';
    detail = 'Fetch everything posted before the bot joined.';
  }

  return (
    <div className={`ch-history ${status?.state === 'error' ? 'is-error' : ''}`} aria-live="polite">
      <div className="ch-history-text">
        <strong>
          {running ? <span className="ch-history-spin" aria-hidden /> : null}
          {title}
        </strong>
        <span>{detail}</span>
      </div>
      {!running && !unavailable ? (
        <form action={action} className="ch-history-form">
          <input type="hidden" name="channelId" value={channelId} />
          <FetchButton again={status?.state === 'done'} waitMinutes={waitMinutes} />
          {state.error ? (
            <span className="err small" role="alert">
              {state.error}
            </span>
          ) : null}
        </form>
      ) : null}
    </div>
  );
}

function FetchButton({ again, waitMinutes }: { again: boolean; waitMinutes: number | null }) {
  const { pending } = useFormStatus();
  return (
    <button className="btn btn-sm" type="submit" disabled={pending || waitMinutes != null} title={waitMinutes != null ? `You can fetch this channel again in ${waitMinutes} minute${waitMinutes === 1 ? '' : 's'}.` : undefined}>
      {pending ? 'Starting…' : waitMinutes != null ? `Fetch again in ${waitMinutes} min` : again ? 'Fetch again' : 'Fetch history'}
    </button>
  );
}
