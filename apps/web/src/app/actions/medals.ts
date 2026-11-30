'use server';

import { refresh } from 'next/cache';
import { defaultMedal, MAX_TIERS, validTiers } from '@emberly/core';
import { requireAdmin } from '@/server/auth';
import { isMedalId, medalSettings, resetMedal, updateMedalOverride } from '@/server/medals';
import * as repo from '@/server/repo';
import { deleteImage, saveImage } from '@/server/uploads';

export interface MedalFormState {
  ok: boolean;
  message: string | null;
  error: string | null;
}

const fail = (error: string): MedalFormState => ({ ok: false, message: null, error });

/**
 * Admin → Medals: save one medal's name, tiers, on/off and coin image, or
 * reset it to the defaults. Only values that differ from the default are
 * stored, so later changes to the defaults still reach untouched medals.
 */
export async function saveMedalAction(_prev: MedalFormState, fd: FormData): Promise<MedalFormState> {
  const admin = await requireAdmin();
  const id = String(fd.get('id') ?? '');
  if (!isMedalId(id)) return fail('Unknown medal.');
  const def = defaultMedal(id)!;
  const current = medalSettings()[id] ?? {};
  const log = (action: string, detail?: string) => repo.addAdminLog({ adminId: admin.id, adminName: admin.name, action, targetLabel: def.name, detail });

  if (fd.get('intent') === 'reset') {
    deleteImage(current.image);
    resetMedal(id);
    log('Reset medal');
    refresh();
    return { ok: true, message: 'Back to the defaults.', error: null };
  }

  const name = String(fd.get('name') ?? '').trim();
  if (!name) return fail('Give the medal a name.');
  if (name.length > 40) return fail('Keep the name to 40 characters or fewer.');

  const raw = Array.from({ length: MAX_TIERS }, (_, i) => String(fd.get(`tier${i + 1}`) ?? '').replace(/[,\s]/g, ''));
  const lastFilled = raw.findLastIndex((v) => v !== '');
  if (raw.slice(0, lastFilled + 1).some((v) => v === '')) return fail('Fill the tiers in order, without gaps.');
  const tiers = raw.slice(0, lastFilled + 1).map(Number);
  if (!validTiers(tiers)) return fail('Tiers must be whole numbers above zero, each larger than the one before.');

  const enabled = fd.get('enabled') === 'on';

  let image: string | null | undefined; // undefined: unchanged
  const file = fd.get('image');
  if (file instanceof File && file.size > 0) {
    const saved = await saveImage('medals', file);
    if (!saved.ok) return fail(saved.error);
    image = saved.url;
  } else if (fd.get('removeImage') === 'on') {
    image = null;
  }
  if (image !== undefined && current.image) deleteImage(current.image);

  const same = (a: number[], b: number[]) => a.length === b.length && a.every((v, i) => v === b[i]);
  updateMedalOverride(id, {
    name: name === def.name ? null : name,
    tiers: same(tiers, def.tiers) ? null : tiers,
    enabled: enabled ? null : false,
    ...(image !== undefined ? { image } : {}),
  });

  const changes = [
    name !== (current.name ?? def.name) ? `name “${name}”` : null,
    !same(tiers, current.tiers ?? def.tiers) ? `tiers ${tiers.join(' / ')}` : null,
    enabled !== (current.enabled ?? true) ? (enabled ? 'turned on' : 'turned off') : null,
    image !== undefined ? (image ? 'new image' : 'image removed') : null,
  ].filter(Boolean);
  if (changes.length) log('Edited medal', changes.join(', '));
  refresh();
  return { ok: true, message: changes.length ? 'Saved.' : 'No changes.', error: null };
}
