'use client';

import { useActionState, useState } from 'react';
import { saveReadmeAction, type ReadmeState } from '@/app/actions/channelReadme';
import { Markdown } from './Markdown';
import { ago } from './postFormat';

const MAX = 20_000;

/**
 * The channel's README, like a GitHub repository's: rendered Markdown, and for
 * the people who run the channel an Edit button with Write / Preview tabs.
 */
export function ChannelReadme({
  channelId,
  text,
  updated,
  canEdit,
}: {
  channelId: string;
  text: string | null;
  updated: { at: string; by: { name: string; handle: string } | null } | null;
  canEdit: boolean;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(text ?? '');
  const [tab, setTab] = useState<'write' | 'preview'>('write');
  const [state, action, pending] = useActionState<ReadmeState, FormData>(async (prev, fd) => {
    const result = await saveReadmeAction(prev, fd);
    if (result.ok) setEditing(false); // Back to the rendered README once it's saved.
    return result;
  }, { ok: false, error: null });

  if (!text && !canEdit) return null;

  if (!editing) {
    return (
      <section className="panel readme" aria-labelledby="readme-h">
        <div className="readme-head">
          <h2 id="readme-h" className="readme-title">
            README
          </h2>
          {canEdit ? (
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => {
                setDraft(text ?? '');
                setTab('write');
                setEditing(true);
              }}
            >
              {text ? 'Edit' : 'Add a README'}
            </button>
          ) : null}
        </div>
        {text ? (
          <>
            <Markdown text={text} />
            {updated ? (
              <p className="readme-meta faint small" suppressHydrationWarning>
                Edited {ago(updated.at)}
                {updated.by ? ` by ${updated.by.name}` : ''}
              </p>
            ) : null}
          </>
        ) : (
          <p className="day-empty">Tell visitors what this channel is about, how often you post and where else to find you. Markdown works, like on GitHub.</p>
        )}
      </section>
    );
  }

  return (
    <form action={action} className="panel readme is-editing" aria-label="Edit README">
      <input type="hidden" name="channelId" value={channelId} />
      <div className="readme-head">
        <div className="readme-tabs" role="tablist" aria-label="README editor">
          <button type="button" role="tab" aria-selected={tab === 'write'} onClick={() => setTab('write')}>
            Write
          </button>
          <button type="button" role="tab" aria-selected={tab === 'preview'} onClick={() => setTab('preview')}>
            Preview
          </button>
        </div>
        <span className={`small ${draft.length > MAX ? 'err' : 'faint'}`}>
          {draft.length.toLocaleString('en-US')}/{MAX.toLocaleString('en-US')}
        </span>
      </div>
      {/* The textarea stays mounted (hidden on Preview) so the form always submits the draft. */}
      <textarea
        name="readme"
        className="input textarea readme-input"
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        rows={14}
        placeholder={'# About this channel\n\nWhat you post, how often, and where else to find you.'}
        hidden={tab !== 'write'}
        aria-label="README (Markdown)"
        autoFocus
      />
      {tab === 'preview' ? <div className="readme-preview">{draft.trim() ? <Markdown text={draft} /> : <p className="faint small">Nothing to preview.</p>}</div> : null}
      <div className="readme-foot">
        <span className="faint small">Markdown: headings, **bold**, lists, links, tables and task lists.</span>
        <div className="adm-inline-actions">
          {state.error ? (
            <span className="err small" role="alert">
              {state.error}
            </span>
          ) : null}
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setEditing(false)} disabled={pending}>
            Cancel
          </button>
          <button type="submit" className="btn btn-sm" disabled={pending || draft.length > MAX}>
            {pending ? 'Saving…' : 'Save README'}
          </button>
        </div>
      </div>
    </form>
  );
}
