import 'server-only';
import { MAX_TIERS, MEDAL_IDS, validLabels, validMark, validTiers, type FaceOverride, type MedalId, type MedalOverride, type MedalSettings } from '@emberly/core';
import * as repo from './repo';

/**
 * Medal overrides set in Admin → Medals (names, tiers, on/off, coin images),
 * stored as one JSON document. Read on every evaluation, so changes apply
 * straight away to dashboards, profiles and medal messages.
 */

const KEY = 'medals.settings';

export function isMedalId(id: string): id is MedalId {
  return (MEDAL_IDS as string[]).includes(id);
}

export function medalSettings(): MedalSettings {
  const raw = repo.getAppSetting(KEY);
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw) as Record<string, MedalOverride>;
    const out: MedalSettings = {};
    for (const [id, o] of Object.entries(parsed)) {
      if (!isMedalId(id) || !o || typeof o !== 'object') continue;
      out[id] = {
        ...(typeof o.name === 'string' ? { name: o.name } : {}),
        ...(validTiers(o.tiers) ? { tiers: o.tiers } : {}),
        ...(typeof o.enabled === 'boolean' ? { enabled: o.enabled } : {}),
        ...(validLabels(o.labels) ? { labels: o.labels } : {}),
        ...(Array.isArray(o.faces) ? { faces: cleanFaces(o.faces) } : {}),
        ...(typeof o.image === 'string' ? { image: o.image } : {}),
      };
    }
    return out;
  } catch {
    return {};
  }
}

const isMedia = (v: unknown): v is string => typeof v === 'string' && /^\/media\/medals\/[a-f0-9]{32}\.(png|jpg|gif|webp)$/.test(v);

/** Keep only well-formed tier faces: an uploaded image, or a short emoji/text mark. */
export function cleanFaces(faces: unknown[]): (FaceOverride | null)[] {
  return faces.slice(0, MAX_TIERS).map((f) => {
    const o = f as FaceOverride | null;
    if (o && isMedia(o.image)) return { image: o.image };
    if (o && validMark(o.emoji)) return { emoji: o.emoji.trim() };
    return null;
  });
}

/** Every uploaded image a medal's overrides point at (to delete on replace or reset). */
export function medalImages(o: MedalOverride | undefined): string[] {
  return [o?.image, ...(o?.faces ?? []).map((f) => f?.image)].filter((x): x is string => !!x);
}

/** Merge `patch` into one medal's overrides; `null` values remove that override. */
export function updateMedalOverride(id: MedalId, patch: { [K in keyof MedalOverride]?: MedalOverride[K] | null }): MedalOverride {
  const all = medalSettings();
  const next: MedalOverride = { ...all[id] };
  for (const [k, v] of Object.entries(patch) as [keyof MedalOverride, unknown][]) {
    if (v === null || v === undefined) delete next[k];
    else (next as Record<string, unknown>)[k] = v;
  }
  if (Object.keys(next).length) all[id] = next;
  else delete all[id];
  repo.setAppSetting(KEY, Object.keys(all).length ? JSON.stringify(all) : null);
  return next;
}

export function resetMedal(id: MedalId) {
  const all = medalSettings();
  delete all[id];
  repo.setAppSetting(KEY, Object.keys(all).length ? JSON.stringify(all) : null);
}
