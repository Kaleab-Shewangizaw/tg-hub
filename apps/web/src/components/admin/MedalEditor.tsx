'use client';

import { useActionState, useState } from 'react';
import { MAX_TIERS, type MedalDefinition } from '@emberly/core';
import { saveMedalAction, type MedalFormState } from '@/app/actions/medals';
import { MedalArt } from '@/components/MedalArt';

const initial: MedalFormState = { ok: false, message: null, error: null };

const KIND_LABEL: Record<MedalDefinition['kind'], (m: MedalDefinition) => string> = {
  'best-post': (m) => `Best single post · ${m.metric}`,
  total: (m) => `Total across posts · ${m.metric}`,
  reaction: (m) => `Total ${m.mark} reactions · counts ${m.labels!.join(' ')}`,
  stars: () => 'Stars on the creator’s channels',
};

/** One medal in Admin → Medals: live coin preview, name, tiers, on/off and image. */
export function MedalEditor({ medal, defaults, earnedBy }: { medal: MedalDefinition; defaults: MedalDefinition; earnedBy: number }) {
  const [state, action, pending] = useActionState(saveMedalAction, initial);
  const [preview, setPreview] = useState<string | null>(null);
  const [removeImage, setRemoveImage] = useState(false);
  const [previewTier, setPreviewTier] = useState(1);
  const image = preview ?? (removeImage ? null : medal.image);
  const customised = medal.name !== defaults.name || medal.tiers.join() !== defaults.tiers.join() || !medal.enabled || !!medal.image;

  return (
    <form action={action} className={`panel adm-medal ${medal.enabled ? '' : 'is-off'}`} aria-labelledby={`m-${medal.id}`}>
      <input type="hidden" name="id" value={medal.id} />
      <div className="adm-medal-head">
        <button type="button" className="adm-medal-coin" onClick={() => setPreviewTier((t) => (t % MAX_TIERS) + 1)} title="Click to preview each tier">
          <MedalArt mark={medal.mark} image={image} tier={previewTier} size={72} />
        </button>
        <div className="adm-medal-title">
          <h2 id={`m-${medal.id}`} className="panel-title">
            {medal.name}
          </h2>
          <p className="faint small">{KIND_LABEL[medal.kind](medal)}</p>
          <p className="faint small">
            {earnedBy === 1 ? 'Earned by 1 creator' : `Earned by ${earnedBy} creators`}
            {customised ? ' · customised' : ''}
          </p>
        </div>
        <input type="checkbox" role="switch" className="switch" name="enabled" defaultChecked={medal.enabled} aria-label={`${medal.name} is on`} />
      </div>

      <div className="field">
        <label htmlFor={`${medal.id}-name`}>Name</label>
        <input id={`${medal.id}-name`} name="name" className="input" defaultValue={medal.name} maxLength={40} required />
      </div>

      <fieldset className="adm-tiers">
        <legend>Tiers</legend>
        {Array.from({ length: MAX_TIERS }, (_, i) => (
          <label key={i} className="adm-tier">
            <span className="faint small">×{i + 1}</span>
            <input
              name={`tier${i + 1}`}
              className="input mono"
              inputMode="numeric"
              pattern="[0-9,]*"
              defaultValue={medal.tiers[i] ?? ''}
              placeholder={i === 0 ? String(defaults.tiers[0]) : 'none'}
              aria-label={`Tier ${i + 1} threshold`}
              required={i === 0}
            />
          </label>
        ))}
        <p className="faint small adm-tiers-hint">Default: {defaults.tiers.map((t) => t.toLocaleString('en-US')).join(' / ')}. Leave later tiers blank for fewer.</p>
      </fieldset>

      <div className="field">
        <label htmlFor={`${medal.id}-image`}>Coin image</label>
        <input
          id={`${medal.id}-image`}
          name="image"
          type="file"
          accept="image/png,image/jpeg,image/webp,image/gif"
          className="input"
          onChange={(e) => {
            const f = e.target.files?.[0];
            setPreview(f ? URL.createObjectURL(f) : null);
          }}
        />
        <span className="hint">PNG, JPEG, WebP or GIF up to 1 MB, shown on the coin face. The metal rim still shows the tier.</span>
        {medal.image && !preview ? (
          <label className="check small">
            <input type="checkbox" name="removeImage" checked={removeImage} onChange={(e) => setRemoveImage(e.target.checked)} /> Remove image and show {medal.mark}
          </label>
        ) : null}
      </div>

      <div className="adm-form-foot">
        <button type="submit" name="intent" value="reset" className="btn btn-ghost btn-sm" disabled={pending || !customised}>
          Reset to defaults
        </button>
        <div className="adm-inline-actions">
          {state.error ? (
            <span className="err small" role="alert">
              {state.error}
            </span>
          ) : state.message && !pending ? (
            <span className="saved-note small" role="status">
              {state.message}
            </span>
          ) : null}
          <button type="submit" name="intent" value="save" className="btn btn-sm" disabled={pending}>
            {pending ? 'Saving…' : 'Save'}
          </button>
        </div>
      </div>
    </form>
  );
}
