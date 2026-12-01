'use client';

import Link from 'next/link';
import { startTransition, useActionState, useRef, useState } from 'react';
import { avatarAction, saveProfileAction, type AvatarFormState, type ProfileFormState } from '@/app/actions/social';
import { Avatar } from './Avatar';
import { SocialIcon } from './SocialIcon';
import { MAX_SOCIALS, normalizeUrl, PLATFORM_NAME, platformOf } from './socials';
import { IconCamera } from './icons';

interface Props {
  initial: { name: string; handle: string; bio: string | null; profilePublic: boolean; avatarUrl: string | null; website: string | null; socials: string[] };
  /** Defaults to your own profile; Admin → Tally account passes the Tally account's actions. */
  saveAction?: (prev: ProfileFormState, fd: FormData) => Promise<ProfileFormState>;
  pictureAction?: (prev: AvatarFormState, fd: FormData) => Promise<AvatarFormState>;
  title?: string;
  description?: string;
}

export function ProfileForm({ initial, saveAction = saveProfileAction, pictureAction = avatarAction, title = 'Public profile', description = 'How other creators find and follow you.' }: Props) {
  const [state, action, pending] = useActionState<ProfileFormState, FormData>(saveAction, { ok: false, error: null });
  const [name, setName] = useState(initial.name);
  const [handle, setHandle] = useState(initial.handle);
  const [bio, setBio] = useState(initial.bio ?? '');
  const [isPublic, setIsPublic] = useState(initial.profilePublic);
  const [website, setWebsite] = useState(initial.website ?? '');
  const [socials, setSocials] = useState(() => Array.from({ length: MAX_SOCIALS }, (_, i) => initial.socials[i] ?? ''));
  const fe = state.fieldErrors ?? {};

  // After a save, show what was actually stored (trimmed, links cleaned up).
  const [shown, setShown] = useState(state);
  if (shown !== state) {
    setShown(state);
    if (state.saved) {
      const v = state.saved;
      setName(v.name);
      setHandle(v.handle);
      setBio(v.bio ?? '');
      setIsPublic(v.profilePublic);
      setWebsite(v.website ?? '');
      setSocials(Array.from({ length: MAX_SOCIALS }, (_, i) => v.socials[i] ?? ''));
    }
  }

  // Submit by hand: <form action> resets the form when the action finishes,
  // which puts the page-load values back into these controlled inputs.
  const onSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    startTransition(() => action(fd));
  };

  return (
    <section className="set-section" id="profile" aria-labelledby="prof-h">
      <div className="set-section-head set-section-head-row">
        <div>
          <h2 id="prof-h" className="set-section-title">
            {title}
          </h2>
          <p className="set-section-desc">{description}</p>
        </div>
        <Link href={`/u/${initial.handle}`} className="btn btn-ghost btn-sm">
          View profile
        </Link>
      </div>
      <AvatarForm name={initial.name} handle={initial.handle} avatarUrl={initial.avatarUrl} action={pictureAction} />
      <form onSubmit={onSubmit} className="set-card">
        <div className="set-row">
          <div className="set-row-text">
            <label htmlFor="p-name">Display name</label>
          </div>
          <div className="set-field">
            <input id="p-name" name="name" className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={60} required aria-invalid={fe.name ? true : undefined} />
            {fe.name ? <span className="err">{fe.name}</span> : null}
          </div>
        </div>
        <div className="set-row">
          <div className="set-row-text">
            <label htmlFor="p-handle">Handle</label>
            <span className="hint">Your profile link.</span>
          </div>
          <div className="set-field">
            <div className="input-affix">
              <span>/u/</span>
              <input
                id="p-handle"
                name="handle"
                className="input"
                value={handle}
                onChange={(e) => setHandle(e.target.value.toLowerCase())}
                maxLength={30}
                autoCapitalize="none"
                autoComplete="off"
                spellCheck={false}
                required
                aria-invalid={fe.handle ? true : undefined}
              />
            </div>
            {fe.handle ? <span className="err">{fe.handle}</span> : null}
          </div>
        </div>
        <div className="set-row">
          <div className="set-row-text">
            <label htmlFor="p-bio">Bio</label>
            <span className="hint">A line about you or your channel.</span>
          </div>
          <div className="set-field">
            <textarea
              id="p-bio"
              name="bio"
              className="input textarea"
              rows={2}
              maxLength={160}
              value={bio}
              onChange={(e) => setBio(e.target.value)}
              placeholder="Developer, creator, and open source enthusiast."
              aria-invalid={fe.bio ? true : undefined}
            />
            <span className="faint small" style={{ justifySelf: 'end' }}>
              {bio.length}/160
            </span>
            {fe.bio ? <span className="err">{fe.bio}</span> : null}
          </div>
        </div>
        <div className="set-row">
          <div className="set-row-text">
            <label htmlFor="p-website">Website</label>
          </div>
          <div className="set-field">
            <div className="social-input">
              <SocialIcon platform="website" />
              <input
                id="p-website"
                name="website"
                className="input"
                value={website}
                onChange={(e) => setWebsite(e.target.value)}
                placeholder="example.com"
                inputMode="url"
                autoCapitalize="none"
                spellCheck={false}
                maxLength={200}
                aria-invalid={fe.website ? true : undefined}
              />
            </div>
            {fe.website ? <span className="err">{fe.website}</span> : null}
          </div>
        </div>
        <div className="set-row">
          <div className="set-row-text">
            <span className="set-label" id="p-socials">
              Social accounts
            </span>
            <span className="hint">Up to {MAX_SOCIALS} links, shown on your profile.</span>
          </div>
          <div className="set-field social-fields" role="group" aria-labelledby="p-socials">
            {socials.map((v, i) => {
              const platform = guessPlatform(v);
              return (
                <div key={i}>
                  <div className="social-input">
                    <SocialIcon platform={platform} />
                    <input
                      name={`social${i}`}
                      className="input"
                      value={v}
                      onChange={(e) => setSocials((s) => s.map((x, j) => (j === i ? e.target.value : x)))}
                      placeholder={i === 0 ? 'https://t.me/yourchannel' : 'Link to social profile'}
                      inputMode="url"
                      autoCapitalize="none"
                      spellCheck={false}
                      maxLength={200}
                      aria-label={`Social account ${i + 1}${platform !== 'link' && v ? ` (${PLATFORM_NAME[platform]})` : ''}`}
                      aria-invalid={fe[`social${i}`] ? true : undefined}
                    />
                  </div>
                  {fe[`social${i}`] ? <span className="err">{fe[`social${i}`]}</span> : null}
                </div>
              );
            })}
          </div>
        </div>
        <div className="set-row">
          <div className="set-row-text">
            <label htmlFor="p-public">Public profile</label>
            <span className="hint">When off, only you can see your profile and nobody new can follow you.</span>
          </div>
          <input id="p-public" name="profilePublic" type="checkbox" role="switch" className="switch" checked={isPublic} onChange={(e) => setIsPublic(e.target.checked)} />
        </div>
        <div className="set-row set-row-end">
          {state.ok && !pending ? (
            <span className="small saved-note" role="status">
              Profile saved
            </span>
          ) : null}
          {state.error ? (
            <span className="err" role="alert">
              {state.error}
            </span>
          ) : null}
          <button className="btn btn-sm" type="submit" disabled={pending}>
            {pending ? 'Saving…' : 'Save profile'}
          </button>
        </div>
      </form>
    </section>
  );
}

/** Profile picture: picking a file uploads it straight away. */
function AvatarForm({ name, handle, avatarUrl, action: pictureAction }: { name: string; handle: string; avatarUrl: string | null; action: NonNullable<Props['pictureAction']> }) {
  const [state, action, pending] = useActionState<AvatarFormState, FormData>(pictureAction, { ok: false, error: null });
  const form = useRef<HTMLFormElement>(null);
  return (
    <form ref={form} action={action} className="set-card avatar-form">
      <div className="set-row">
        <div className="avatar-form-main">
          <Avatar name={name} seed={handle} src={avatarUrl} size={64} />
          <div className="set-row-text">
            <span className="avatar-form-label">Profile picture</span>
            <span className="hint">PNG, JPEG, WebP or GIF, up to 2 MB. Square images look best.</span>
            {state.error ? (
              <span className="err" role="alert">
                {state.error}
              </span>
            ) : null}
          </div>
        </div>
        <div className="avatar-form-actions">
          {avatarUrl ? (
            <button type="submit" name="intent" value="remove" className="btn btn-ghost btn-sm" disabled={pending}>
              Remove
            </button>
          ) : null}
          <label className={`btn btn-sm ${pending ? 'is-busy' : ''}`}>
            <IconCamera size={15} /> {pending ? 'Uploading…' : avatarUrl ? 'Change' : 'Upload'}
            <input
              type="file"
              name="avatar"
              accept="image/png,image/jpeg,image/webp,image/gif"
              className="sr-only"
              disabled={pending}
              onChange={(e) => {
                if (e.target.files?.length) form.current?.requestSubmit();
              }}
            />
          </label>
        </div>
      </div>
    </form>
  );
}

/** Icon for a link as it's typed; a generic link until it parses. */
function guessPlatform(value: string) {
  if (!value.trim()) return 'link' as const;
  const r = normalizeUrl(value);
  return 'url' in r ? platformOf(r.url) : ('link' as const);
}
