import 'server-only';
import { MEDAL_IDS, validTiers, type MedalId, type MedalOverride, type MedalSettings } from '@emberly/core';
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
        ...(typeof o.image === 'string' ? { image: o.image } : {}),
      };
    }
    return out;
  } catch {
    return {};
  }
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
