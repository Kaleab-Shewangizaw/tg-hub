'use client';

import { useActionState, useState } from 'react';
import { useFormStatus } from 'react-dom';
import { sendAnnouncementAction, testAnnouncementAction, type AnnounceState } from '@/app/actions/announcements';
import { ANNOUNCEMENT_FOOTER, ANNOUNCEMENT_MAX, announcementHtml, BUTTON_TEXT_MAX } from '../announceFormat';

const initial: AnnounceState = { ok: false, message: null, error: null };

function Result({ state }: { state: AnnounceState }) {
  if (state.error)
    return (
      <p className="err small" role="alert">
        {state.error}
      </p>
    );
  return state.message ? (
    <p className="saved-note small" role="status">
      {state.message}
    </p>
  ) : null;
}

function Button({ children, pending: label, className, formAction, confirm }: { children: React.ReactNode; pending: string; className: string; formAction: (fd: FormData) => void; confirm?: string }) {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      className={className}
      disabled={pending}
      formAction={formAction}
      onClick={(e) => {
        if (confirm && !window.confirm(confirm)) e.preventDefault();
      }}
    >
      {pending ? label : children}
    </button>
  );
}

/**
 * Admin → Announcements: write a message (with **bold**, _italic_ and
 * [links](https://…)), an optional button, pick who gets it, see exactly how
 * it will look in Telegram, send yourself a test, then send it.
 */
export function AnnouncementForm({ counts }: { counts: { all: number; owners: number } }) {
  const [test, testAction] = useActionState(testAnnouncementAction, initial);
  const [sent, sendAction] = useActionState(sendAnnouncementAction, initial);
  const [text, setText] = useState('');
  const [buttonText, setButtonText] = useState('');
  const [buttonUrl, setButtonUrl] = useState('');
  const [audience, setAudience] = useState<'all' | 'owners' | 'one'>('all');
  const [handle, setHandle] = useState('');

  const who = audience === 'all' ? `${counts.all} ${counts.all === 1 ? 'person' : 'people'}` : audience === 'owners' ? `${counts.owners} channel ${counts.owners === 1 ? 'owner' : 'owners'}` : handle ? `@${handle.replace(/^@/, '')}` : 'one person';

  return (
    <form className="ann-form">
      <div className="ann-grid">
        <div className="ann-fields">
          <label className="field">
            <span className="label">Message</span>
            <textarea className="input" name="text" rows={8} maxLength={ANNOUNCEMENT_MAX} value={text} onChange={(e) => setText(e.target.value)} placeholder="What’s new on Tally…" required />
            <span className="small faint">
              **bold**, _italic_ and [link text](https://…) work. {text.length.toLocaleString('en-US')} / {ANNOUNCEMENT_MAX.toLocaleString('en-US')}
            </span>
          </label>

          <div className="ann-row">
            <label className="field">
              <span className="label">Button text (optional)</span>
              <input className="input" name="buttonText" maxLength={BUTTON_TEXT_MAX} value={buttonText} onChange={(e) => setButtonText(e.target.value)} placeholder="Open Tally" />
            </label>
            <label className="field">
              <span className="label">Button link</span>
              <input className="input" name="buttonUrl" type="url" value={buttonUrl} onChange={(e) => setButtonUrl(e.target.value)} placeholder="https://…" />
            </label>
          </div>

          <fieldset className="ann-audience">
            <legend className="label">Send to</legend>
            <label>
              <input type="radio" name="audience" value="all" checked={audience === 'all'} onChange={() => setAudience('all')} />
              <span>
                Everyone <span className="faint">· {counts.all.toLocaleString('en-US')}</span>
              </span>
            </label>
            <label>
              <input type="radio" name="audience" value="owners" checked={audience === 'owners'} onChange={() => setAudience('owners')} />
              <span>
                Channel owners <span className="faint">· {counts.owners.toLocaleString('en-US')}</span>
              </span>
            </label>
            <label>
              <input type="radio" name="audience" value="one" checked={audience === 'one'} onChange={() => setAudience('one')} />
              <span>One person</span>
            </label>
            {audience === 'one' ? <input name="handle" className="input ann-handle" value={handle} onChange={(e) => setHandle(e.target.value)} placeholder="@handle" aria-label="Their @handle" required /> : null}
            <p className="small faint">Only people who linked Telegram and kept announcements on. Suspended accounts are skipped.</p>
          </fieldset>
        </div>

        <div className="ann-preview" aria-label="Preview">
          <span className="label">Preview</span>
          <div className="ann-bubble">
            {text.trim() ? (
              // Built by announcementHtml: everything escaped except <b>, <i> and http(s) links.
              <p dangerouslySetInnerHTML={{ __html: announcementHtml(text) }} />
            ) : (
              <p className="faint">Your message shows here as Telegram will show it.</p>
            )}
            <p className="ann-foot" dangerouslySetInnerHTML={{ __html: ANNOUNCEMENT_FOOTER }} />
          </div>
          {buttonText && buttonUrl ? <span className="ann-tgbutton">{buttonText}</span> : null}
        </div>
      </div>

      <div className="ann-actions">
        <Button className="btn btn-ghost" pending="Sending…" formAction={testAction}>
          Send me a test
        </Button>
        <Button className="btn btn-accent" pending="Starting…" formAction={sendAction} confirm={`Send this announcement to ${who}? It can’t be taken back.`}>
          Send to {who}
        </Button>
      </div>
      <Result state={test} />
      <Result state={sent} />
    </form>
  );
}
