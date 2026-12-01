import 'server-only';
import { MAX_SOCIALS, normalizeUrl } from '@/components/socials';
import { validateHandle } from './handles';
import * as repo from './repo';
import { isSystemUser } from './system';
import { deleteImage, saveImage } from './uploads';

/**
 * Saving a public profile from the profile form. Shared by Settings (your own
 * profile) and Admin → Tally account, so both validate the same way.
 */

export interface ProfileFormState {
  ok: boolean;
  error: string | null;
  fieldErrors?: Partial<Record<'name' | 'handle' | 'bio' | 'website' | `social${number}`, string>>;
  /** What was stored, after trimming and URL clean-up, so the form can show it. */
  saved?: { name: string; handle: string; bio: string | null; profilePublic: boolean; website: string | null; socials: string[] };
}

export interface AvatarFormState {
  ok: boolean;
  error: string | null;
}

export function saveProfile(userId: string, fd: FormData): ProfileFormState {
  const name = String(fd.get('name') ?? '').trim();
  const handle = String(fd.get('handle') ?? '')
    .trim()
    .replace(/^@/, '')
    .toLowerCase();
  const bio = String(fd.get('bio') ?? '').trim();
  const profilePublic = fd.get('profilePublic') === 'on';

  const fieldErrors: ProfileFormState['fieldErrors'] = {};
  if (name.length < 1 || name.length > 60) fieldErrors.name = 'Use 1–60 characters.';
  // Only the Tally account may use reserved handles (its own, @tally).
  const handleError = validateHandle(handle, { allowReserved: isSystemUser(userId) });
  if (handleError) fieldErrors.handle = handleError;
  if (bio.length > 160) fieldErrors.bio = 'Keep it to 160 characters.';

  let website: string | null = null;
  const rawWebsite = String(fd.get('website') ?? '').trim();
  if (rawWebsite) {
    const r = normalizeUrl(rawWebsite);
    if ('error' in r) fieldErrors.website = r.error;
    else website = r.url;
  }
  const socials: string[] = [];
  for (let i = 0; i < MAX_SOCIALS; i++) {
    const raw = String(fd.get(`social${i}`) ?? '').trim();
    if (!raw) continue;
    const r = normalizeUrl(raw);
    if ('error' in r) fieldErrors[`social${i}`] = r.error;
    else if (!socials.includes(r.url)) socials.push(r.url);
  }
  if (Object.keys(fieldErrors).length) return { ok: false, error: null, fieldErrors };

  const saved = { name, handle, bio: bio || null, profilePublic, website, socials };
  if (!repo.updateProfile(userId, saved)) {
    return { ok: false, error: null, fieldErrors: { handle: 'That handle is taken. Try another.' } };
  }
  return { ok: true, error: null, saved };
}

/** Upload a new profile picture (field `avatar`), or remove it (intent=remove). */
export async function saveAvatar(user: Pick<repo.UserRecord, 'id' | 'avatarUrl'>, fd: FormData): Promise<AvatarFormState> {
  if (fd.get('intent') === 'remove') {
    deleteImage(user.avatarUrl);
    repo.setAvatar(user.id, null);
    return { ok: true, error: null };
  }
  const file = fd.get('avatar');
  const saved = await saveImage('avatars', file instanceof File ? file : null);
  if (!saved.ok) return { ok: false, error: saved.error };
  deleteImage(user.avatarUrl);
  repo.setAvatar(user.id, saved.url);
  return { ok: true, error: null };
}
