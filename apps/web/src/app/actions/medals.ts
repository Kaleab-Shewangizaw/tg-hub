'use server';

import { refresh } from 'next/cache';
import { defaultMedal, MAX_TIERS, validLabels, validMark, validTiers, type FaceOverride } from '@emberly/core';
import { requireAdmin } from '@/server/auth';
import { cleanFaces, isMedalId, medalImages, medalSettings, resetMedal, updateMedalOverride } from '@/server/medals';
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
    for (const img of medalImages(current)) deleteImage(img);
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

  // Reaction medals: the palette's ticked reactions plus any typed extras.
  let labels: string[] | null = null;
  if (def.kind === 'reaction') {
    const picked = fd.getAll('label').map(String);
    const extra = String(fd.get('labelsExtra') ?? '')
      // Typed extras are single emoji or words; "⭐ Paid" and "Custom emoji" are palette toggles.
      .split(/[\s,]+/)
      .map((x) => x.trim())
      .filter(Boolean);
    const seen = new Set<string>();
    labels = [...picked, ...extra].filter((l) => {
      const k = l.replace(/\uFE0F/g, '');
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
    if (!labels.length) return fail('Pick at least one reaction for this medal to count.');
    if (!validLabels(labels)) return fail('Use up to 24 reactions, each under 24 characters.');
  }

  // Faces per tier: keep, use an emoji/text, upload an image, or fall back to the tier below.
  const oldFaces = current.faces ?? (current.image ? [{ image: current.image }] : []);
  const faces: (FaceOverride | null)[] = [];
  for (let i = 0; i < tiers.length; i++) {
    const mode = String(fd.get(`face${i}`) ?? 'inherit');
    if (mode === 'emoji') {
      const emoji = String(fd.get(`face${i}Emoji`) ?? '').trim();
      if (!validMark(emoji)) return fail(`×${i + 1}: use an emoji or up to 4 characters for the coin face.`);
      faces.push({ emoji });
    } else if (mode === 'image') {
      const file = fd.get(`face${i}File`);
      if (file instanceof File && file.size > 0) {
        const saved = await saveImage('medals', file);
        if (!saved.ok) return fail(`×${i + 1}: ${saved.error}`);
        faces.push({ image: saved.url });
      } else if (oldFaces[i]?.image) {
        faces.push({ image: oldFaces[i]!.image });
      } else {
        return fail(`×${i + 1}: choose an image to upload.`);
      }
    } else {
      faces.push(null);
    }
  }
  while (faces.length && !faces[faces.length - 1]) faces.pop();
  const kept = new Set(faces.map((f) => f?.image).filter(Boolean));
  for (const img of medalImages(current)) if (!kept.has(img)) deleteImage(img);

  const same = (a: (string | number)[], b: (string | number)[]) => a.length === b.length && a.every((v, i) => v === b[i]);
  const prevLabels = current.labels ?? def.labels ?? [];
  const trim = (f: (FaceOverride | null)[]) => {
    const out = [...f];
    while (out.length && !out[out.length - 1]) out.pop();
    return JSON.stringify(out);
  };
  const facesChanged = trim(cleanFaces(oldFaces)) !== trim(faces);
  updateMedalOverride(id, {
    name: name === def.name ? null : name,
    tiers: same(tiers, def.tiers) ? null : tiers,
    enabled: enabled ? null : false,
    labels: labels && !same(labels, def.labels ?? []) ? labels : null,
    faces: faces.length ? faces : null,
    image: null,
  });

  const changes = [
    name !== (current.name ?? def.name) ? `name “${name}”` : null,
    !same(tiers, current.tiers ?? def.tiers) ? `tiers ${tiers.join(' / ')}` : null,
    enabled !== (current.enabled ?? true) ? (enabled ? 'turned on' : 'turned off') : null,
    labels && !same(labels, prevLabels) ? `reactions ${labels.join(' ')}` : null,
    facesChanged ? 'coin faces' : null,
  ].filter(Boolean);
  if (changes.length) log('Edited medal', changes.join(', '));
  refresh();
  return { ok: true, message: changes.length ? 'Saved.' : 'No changes.', error: null };
}
