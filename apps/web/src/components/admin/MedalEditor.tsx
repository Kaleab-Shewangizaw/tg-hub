'use client';

import { useActionState, useState } from 'react';
import { MAX_TIERS, milestone, validMark, type FaceOverride, type MedalDefinition } from '@emberly/core';
import { saveMedalAction, type MedalFormState } from '@/app/actions/medals';
import { MedalArt } from '@/components/MedalArt';

const initial: MedalFormState = { ok: false, message: null, error: null };

/** Telegram's standard reactions, plus the two non-emoji kinds the bot reports. */
const PALETTE = [
  '👍', '👎', '❤️', '🔥', '🥰', '👏', '😁', '🤔', '🤯', '😱', '🤬', '😢', '🎉', '🤩', '🤮', '💩', '🙏', '👌', '🕊', '🤡',
  '🥱', '🥴', '😍', '🐳', '❤‍🔥', '🌚', '🌭', '💯', '🤣', '⚡', '🍌', '🏆', '💔', '🤨', '😐', '🍓', '🍾', '💋', '🖕', '😈',
  '😴', '😭', '🤓', '👻', '👨‍💻', '👀', '🎃', '🙈', '😇', '😨', '🤝', '✍', '🤗', '🫡', '🎅', '🎄', '☃', '💅', '🤪', '🗿',
  '🆒', '💘', '🙉', '🦄', '😘', '💊', '🙊', '😎', '👾', '🤷', '😡', '😂', '😆', '😹', '⭐',
];
const SPECIAL = ['⭐ Paid', 'Custom emoji'];
const key = (l: string) => l.replace(/️/g, '');

const KIND_LABEL: Record<MedalDefinition['kind'], (m: MedalDefinition) => string> = {
  'best-post': (m) => `Best single post · ${m.metric}`,
  total: (m) => `Total across posts · ${m.metric}`,
  reaction: () => 'Total of the reactions below, across posts',
  stars: () => 'Stars on the creator’s channels',
};

type Mode = 'inherit' | 'emoji' | 'image';

/**
 * One medal in Admin → Medals: name, on/off, the reactions it counts, and for
 * each tier (×1–×4) the threshold and the coin face (an emoji/text or an
 * image), with a live preview of every tier's coin.
 */
export function MedalEditor({
  medal,
  defaults,
  saved,
  earnedBy,
}: {
  medal: MedalDefinition;
  defaults: MedalDefinition;
  /** The stored per-tier face overrides (not the resolved faces). */
  saved: (FaceOverride | null)[];
  earnedBy: number;
}) {
  const [state, action, pending] = useActionState(saveMedalAction, initial);
  const [tiers, setTiers] = useState(() => Array.from({ length: MAX_TIERS }, (_, i) => (medal.tiers[i] != null ? String(medal.tiers[i]) : '')));
  const [modes, setModes] = useState<Mode[]>(() => Array.from({ length: MAX_TIERS }, (_, i) => (saved[i]?.image ? 'image' : saved[i]?.emoji ? 'emoji' : 'inherit')));
  const [emojis, setEmojis] = useState(() => Array.from({ length: MAX_TIERS }, (_, i) => saved[i]?.emoji ?? ''));
  const [files, setFiles] = useState<(string | null)[]>(() => Array(MAX_TIERS).fill(null));
  const [labels, setLabels] = useState<string[]>(medal.labels ?? []);
  const [extra, setExtra] = useState(() => (medal.labels ?? []).filter((l) => !PALETTE.some((p) => key(p) === key(l)) && !SPECIAL.includes(l)).join(' '));
  const used = tiers.findLastIndex((t) => t.trim() !== '') + 1;
  const customised =
    medal.name !== defaults.name ||
    medal.tiers.join() !== defaults.tiers.join() ||
    !medal.enabled ||
    saved.some(Boolean) ||
    (medal.labels ?? []).join() !== (defaults.labels ?? []).join();

  const set = <T,>(setter: React.Dispatch<React.SetStateAction<T[]>>, i: number, v: T) => setter((xs) => xs.map((x, j) => (j === i ? v : x)));

  // Mirror the server's face rules for the preview: own face, else the tier below's, else the default.
  const previews: { mark: string; image: string | null }[] = [];
  for (let i = 0; i < MAX_TIERS; i++) {
    const n = Number(tiers[i]?.replace(/[,\s]/g, ''));
    const base = { mark: medal.id === 'crowd-pleaser' && n > 0 ? milestone(n) : defaults.mark, image: null };
    const own =
      modes[i] === 'image' && (files[i] ?? saved[i]?.image)
        ? { mark: base.mark, image: (files[i] ?? saved[i]?.image)! }
        : modes[i] === 'emoji' && validMark(emojis[i])
          ? { mark: emojis[i]!.trim(), image: null }
          : null;
    const anyBelow = modes.slice(0, i).some((m) => m !== 'inherit');
    previews.push(own ?? (i > 0 && anyBelow ? previews[i - 1]! : base));
  }

  return (
    <form action={action} className={`panel adm-medal ${medal.enabled ? '' : 'is-off'}`} aria-labelledby={`m-${medal.id}`}>
      <input type="hidden" name="id" value={medal.id} />
      <div className="adm-medal-head">
        <div className="adm-medal-title">
          <h2 id={`m-${medal.id}`} className="panel-title">
            {medal.name}
          </h2>
          <p className="faint small">
            {KIND_LABEL[medal.kind](medal)} · {earnedBy === 1 ? 'earned by 1 creator' : `earned by ${earnedBy} creators`}
            {customised ? ' · customised' : ''}
          </p>
        </div>
        <input type="checkbox" role="switch" className="switch" name="enabled" defaultChecked={medal.enabled} aria-label={`${medal.name} is on`} />
      </div>

      <div className="field">
        <label htmlFor={`${medal.id}-name`}>Name</label>
        <input id={`${medal.id}-name`} name="name" className="input" defaultValue={medal.name} maxLength={40} required />
      </div>

      {medal.kind === 'reaction' ? (
        <fieldset className="adm-reacts">
          <legend>Reactions it counts</legend>
          <div className="adm-palette">
            {[...PALETTE, ...SPECIAL].map((p) => {
              const on = labels.some((l) => key(l) === key(p));
              return (
                <label key={p} className={`adm-react ${on ? 'is-on' : ''} ${SPECIAL.includes(p) ? 'is-word' : ''}`} title={p}>
                  <input
                    type="checkbox"
                    name="label"
                    value={p}
                    checked={on}
                    onChange={(e) => setLabels((ls) => (e.target.checked ? [...ls, p] : ls.filter((l) => key(l) !== key(p))))}
                    className="sr-only"
                  />
                  {p}
                </label>
              );
            })}
          </div>
          <div className="field">
            <label htmlFor={`${medal.id}-extra`}>Other reactions</label>
            <input
              id={`${medal.id}-extra`}
              name="labelsExtra"
              className="input"
              value={extra}
              onChange={(e) => setExtra(e.target.value)}
              placeholder="Any emoji not in the list, separated by spaces"
              autoComplete="off"
            />
          </div>
          <p className="faint small">Default: {(defaults.labels ?? []).join(' ')}</p>
        </fieldset>
      ) : null}

      <fieldset className="adm-tiers">
        <legend>Tiers and coins</legend>
        {Array.from({ length: MAX_TIERS }, (_, i) => {
          const off = i >= Math.max(used, 1);
          return (
            <div key={i} className={`adm-tier ${off ? 'is-unused' : ''}`}>
              <div className="adm-tier-coin">
                <MedalArt mark={previews[i]!.mark} image={previews[i]!.image} tier={i + 1} size={68} />
              </div>
              <label className="adm-tier-field">
                <span className="faint small">×{i + 1} at</span>
                <input
                  name={`tier${i + 1}`}
                  className="input mono"
                  inputMode="numeric"
                  pattern="[0-9,]*"
                  value={tiers[i]}
                  onChange={(e) => set(setTiers, i, e.target.value)}
                  placeholder={i === 0 ? String(defaults.tiers[0]) : 'not used'}
                  aria-label={`Tier ${i + 1} threshold`}
                  required={i === 0}
                />
              </label>
              <select
                name={`face${i}`}
                className="input"
                value={modes[i]}
                onChange={(e) => set(setModes, i, e.target.value as Mode)}
                aria-label={`Tier ${i + 1} coin face`}
                disabled={off}
              >
                <option value="inherit">{i === 0 ? 'Default face' : `Same as ×${i}`}</option>
                <option value="emoji">Emoji or text</option>
                <option value="image">Image</option>
              </select>
              {modes[i] === 'emoji' && !off ? (
                <input
                  name={`face${i}Emoji`}
                  className="input adm-face-emoji"
                  value={emojis[i]}
                  onChange={(e) => set(setEmojis, i, e.target.value)}
                  placeholder="😂"
                  maxLength={24}
                  aria-label={`Tier ${i + 1} emoji or text`}
                  aria-invalid={emojis[i] && !validMark(emojis[i]) ? true : undefined}
                />
              ) : null}
              {modes[i] === 'image' && !off ? (
                <input
                  name={`face${i}File`}
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/gif"
                  className="input"
                  aria-label={`Tier ${i + 1} image`}
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    set(setFiles, i, f ? URL.createObjectURL(f) : null);
                  }}
                />
              ) : null}
            </div>
          );
        })}
        <p className="faint small adm-tiers-hint">
          Default thresholds: {defaults.tiers.map((t) => t.toLocaleString('en-US')).join(' / ')}. Leave later tiers blank for fewer. Faces can be an emoji, up to 4 characters, or a PNG, JPEG, WebP or GIF up to 1 MB; the metal rim always shows the tier.
        </p>
      </fieldset>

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
