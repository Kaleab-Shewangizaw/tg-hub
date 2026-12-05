'use client';

import { useRouter } from 'next/navigation';
import { useActionState, useState, useTransition } from 'react';
import { descriptionClaimAction, removeChannelAction, simulateLinkAction, startLinkAction, verifyChannelAction, type DescriptionState, type VerifyState } from '@/app/actions/channels';
import { IconCheck, IconCircle, IconTelegram, IconUpload } from './icons';

export function LinkTelegram({ mode, linked }: { mode: 'live' | 'development'; linked: boolean }) {
  const [link, setLink] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);

  if (mode === 'development') {
    return (
      <form action={simulateLinkAction}>
        <button className={`btn ${linked ? 'btn-ghost' : 'btn-accent'}`} type="submit">
          <IconTelegram size={15} /> Simulate pressing Start
        </button>
      </form>
    );
  }

  if (link) {
    return (
      <div className="stack" style={{ gap: 8 }}>
        <a className="btn btn-accent" href={link} target="_blank" rel="noreferrer" style={{ justifySelf: 'start' }}>
          <IconTelegram size={15} /> Open Telegram
        </a>
        <p className="faint small">Press Start in the bot, then refresh this page. Link expires in 30 minutes.</p>
      </div>
    );
  }

  return (
    <div className="stack" style={{ gap: 8 }}>
      <button
        className={`btn ${linked ? 'btn-ghost' : 'btn-accent'}`}
        style={{ justifySelf: 'start' }}
        disabled={pending}
        onClick={() =>
          start(async () => {
            try {
              const r = await startLinkAction();
              if (r.error) setError(r.error);
              else if (r.url) setLink(r.url);
              else setError('Bot username isn’t configured on the server.');
            } catch {
              setError('Couldn’t create a link. Try again.');
            }
          })
        }
      >
        <IconTelegram size={15} /> {pending ? 'Preparing…' : 'Link Telegram'}
      </button>
      {error ? (
        <p className="alert" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}

export function VerifyChannelForm() {
  const [state, action, pending] = useActionState<VerifyState, FormData>(verifyChannelAction, { result: null, error: null });
  return (
    <div className="stack" style={{ gap: 10 }}>
      <form action={action} className="row-form">
        <label htmlFor="channel" className="sr-only">
          Channel username
        </label>
        <input id="channel" name="channel" className="input" placeholder="@yourchannel" autoComplete="off" />
        <button className="btn" type="submit" disabled={pending}>
          {pending ? 'Checking…' : 'Check'}
        </button>
      </form>
      {state.error ? (
        <p className="alert" role="alert">
          {state.error}
        </p>
      ) : null}
      {state.result ? (
        <ul className="checks" aria-live="polite">
          {state.result.checks.map((c) => (
            <li key={c.label}>
              <span className={c.passed ? 'ok' : 'todo'}>{c.passed ? <IconCheck size={18} /> : <IconCircle size={18} />}</span>
              <span>
                {c.label}
                {!c.passed && c.help ? <span className="faint small" style={{ display: 'block' }}>{c.help}</span> : null}
              </span>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

/** "@Name", "t.me/name/12" → "name", to tell whether a code shown is still for the channel typed. */
const bareHandle = (ref: string) =>
  ref
    .trim()
    .replace(/^(https?:\/\/)?(www\.)?(t|telegram)\.me\//i, '')
    .replace(/^@/, '')
    .split('/')[0]!
    .toLowerCase();

/** Connect a public channel by putting a code in its description: get the code, save it on Telegram, check. */
export function DescriptionClaimForm() {
  const [state, action, pending] = useActionState<DescriptionState, FormData>(descriptionClaimAction, null);
  const [channel, setChannel] = useState('');
  const [copied, setCopied] = useState(false);
  const code = state && 'code' in state && state.code && state.handle && bareHandle(channel) === state.handle.toLowerCase() ? state : null;
  const connected = state?.ok && state.state === 'connected' ? state : null;

  return (
    <form action={action} className="stack" style={{ gap: 10 }}>
      <div className="row-form">
        <label htmlFor="desc-channel" className="sr-only">
          Channel username
        </label>
        <input id="desc-channel" name="channel" className="input" placeholder="@yourchannel" autoComplete="off" value={channel} onChange={(e) => setChannel(e.target.value)} />
        <button className="btn" type="submit" name="intent" value="code" disabled={pending}>
          {pending ? 'Checking…' : 'Get a code'}
        </button>
      </div>
      {code && !connected ? (
        <div className="desc-code">
          <p className="small">
            Paste this anywhere in <b>{code.title}</b>’s description (on Telegram: channel info → Edit → Description), then save:
          </p>
          <div className="desc-code-row">
            <span className="code desc-code-value">{code.code}</span>
            <button
              type="button"
              className="btn btn-sm btn-ghost"
              onClick={() => {
                void navigator.clipboard?.writeText(code.code!).then(() => setCopied(true));
              }}
            >
              {copied ? 'Copied' : 'Copy'}
            </button>
          </div>
          <button className="btn btn-accent" type="submit" name="intent" value="check" disabled={pending} style={{ justifySelf: 'start' }}>
            {pending ? 'Checking…' : 'Check description'}
          </button>
          <p className="faint small">The code only works for your Tally account. You can delete it from the description once the channel is connected.</p>
        </div>
      ) : null}
      {state && !state.ok ? (
        <p className="alert" role="alert">
          {state.error}
        </p>
      ) : null}
      {connected ? (
        <p className="banner banner-mint" role="status">
          <b>{connected.title}</b> is connected. Its past posts are being fetched, and new ones show up within about 5 minutes. You can remove the code from the description now.
        </p>
      ) : null}
    </form>
  );
}

const MAX_EXPORT_MB = 20;

/** Telegram Desktop export upload. Sent to /api/import/telegram, the one endpoint that accepts large files. */
export function ImportForm() {
  const router = useRouter();
  const [state, setState] = useState<{ message: string | null; error: string | null }>({ message: null, error: null });
  const [pending, setPending] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const name = file?.name ?? null;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!file) return;
    if (file.size > MAX_EXPORT_MB * 1024 * 1024) {
      setState({ message: null, error: `That file is larger than ${MAX_EXPORT_MB} MB. Export without media (JSON only).` });
      return;
    }
    setPending(true);
    try {
      const res = await fetch('/api/import/telegram', { method: 'POST', body: file, headers: { 'Content-Type': 'application/json' } });
      const body = (await res.json().catch(() => ({}))) as { message?: string; error?: string };
      setState({ message: body.message ?? null, error: body.error ?? (res.ok ? null : 'Import failed. Please try again.') });
      if (res.ok) router.refresh();
    } catch {
      setState({ message: null, error: 'Couldn’t reach the server. Check your connection and try again.' });
    } finally {
      setPending(false);
    }
  };

  return (
    <form onSubmit={submit} className="stack" style={{ gap: 10 }}>
      <label className={`dropzone ${name ? 'has-file' : ''}`}>
        <input name="export" type="file" accept="application/json,.json" className="sr-only" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
        <IconUpload size={18} />
        <span>{name ?? 'Choose result.json'}</span>
      </label>
      <button className="btn" type="submit" disabled={pending || !name}>
        {pending ? 'Importing…' : 'Import posts'}
      </button>
      {state.message ? (
        <p className="banner banner-mint" role="status">
          {state.message}
        </p>
      ) : null}
      {state.error ? (
        <p className="alert" role="alert">
          {state.error}
        </p>
      ) : null}
    </form>
  );
}

export function RemoveChannelButton({ channelId, title, viaDescription = false }: { channelId: string; title: string; viaDescription?: boolean }) {
  const back = viaDescription
    ? 'You can add it back any time with a description code, from “Connect another channel” on this page (its past posts are fetched again).'
    : 'The bot stays in the channel, so you can add it back any time from “Connect another channel” on this page (its past posts are fetched again).';
  return (
    <form
      action={removeChannelAction}
      onSubmit={(e) => {
        if (!confirm(`Remove ${title} and its recorded posts from Tally? ${back}`)) e.preventDefault();
      }}
    >
      <input type="hidden" name="channelId" value={channelId} />
      <button className="btn-text btn-quiet small" type="submit">
        Remove channel
      </button>
    </form>
  );
}
