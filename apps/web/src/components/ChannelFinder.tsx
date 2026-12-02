'use client';

import { useActionState, useState } from 'react';
import { addFoundChannelAction, type AddChannelState } from '@/app/actions/channels';
import { ChannelAvatar } from './ChannelAvatar';
import { VerifyChannelForm } from './ChannelForms';
import { IconCheck, IconSearch } from './icons';

export interface FoundChannelItem {
  id: string;
  title: string;
  handle: string | null;
  photoUrl: string | null;
  memberCount: number | null;
}

/**
 * Channels → Connect: channels the bot is already in that Telegram says you
 * manage, one button each; a search over them; and, for anything not listed,
 * an @username check or forwarding a post to the bot.
 */
export function ChannelFinder({ found, botName }: { found: FoundChannelItem[]; botName: string }) {
  const [q, setQ] = useState('');
  const term = q.trim().replace(/^@/, '').toLowerCase();
  const shown = term ? found.filter((c) => c.title.toLowerCase().includes(term) || c.handle?.toLowerCase().includes(term)) : found;

  return (
    <div className="finder">
      {found.length > 0 ? (
        <>
          <p className="small muted">Found on Telegram: channels {botName} is in that you manage.</p>
          {found.length > 4 ? (
            <label className="finder-search">
              <IconSearch size={15} />
              <span className="sr-only">Search your channels</span>
              <input className="input" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search your channels" autoComplete="off" />
            </label>
          ) : null}
          <ul className="finder-list">
            {shown.map((c) => (
              <FoundRow key={c.id} c={c} />
            ))}
            {shown.length === 0 ? <li className="small muted">No channel matches “{q}”.</li> : null}
          </ul>
        </>
      ) : (
        <p className="small muted">
          No channels to add yet. Once {botName} is an admin of your channel, it shows up here, or it connects by itself.
        </p>
      )}

      <div className="finder-other">
        <p className="small">
          <b>Public channel?</b> Check it by its @username or t.me link:
        </p>
        <VerifyChannelForm />
        <p className="small">
          <b>Private channel, or not listed?</b> Forward any post from it to {botName}. If you manage the channel, the bot adds it to your account and replies.
        </p>
      </div>
    </div>
  );
}

function FoundRow({ c }: { c: FoundChannelItem }) {
  const [state, action, pending] = useActionState<AddChannelState, FormData>(addFoundChannelAction, { ok: false, message: null, error: null });
  return (
    <li className="finder-row">
      <ChannelAvatar src={c.photoUrl} title={c.title} size={36} />
      <span className="finder-name">
        <b>{c.title}</b>
        <span className="faint small">
          {c.handle ? `@${c.handle}` : 'Private channel'}
          {c.memberCount != null ? ` · ${c.memberCount.toLocaleString('en-US')} subscribers` : ''}
        </span>
        {state.error ? (
          <span className="err small" role="alert">
            {state.error}
          </span>
        ) : null}
      </span>
      {state.ok ? (
        <span className="chip chip-mint" role="status">
          <IconCheck size={14} /> {state.message ?? 'Added'}
        </span>
      ) : (
        <form action={action}>
          <input type="hidden" name="channelId" value={c.id} />
          <button type="submit" className="btn btn-sm btn-accent" disabled={pending}>
            {pending ? 'Checking…' : 'Add to my account'}
          </button>
        </form>
      )}
    </li>
  );
}
