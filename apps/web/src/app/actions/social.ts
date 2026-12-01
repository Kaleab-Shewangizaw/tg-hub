'use server';

import { refresh } from 'next/cache';
import { requireUser } from '@/server/auth';
import { validateHandle } from '@/server/handles';
import { checkMedalsSafely } from '@/server/notify';
import * as repo from '@/server/repo';
import { deleteImage, saveImage } from '@/server/uploads';
import { MAX_SOCIALS, normalizeUrl } from '@/components/socials';

/** Follow or unfollow a public creator. Form fields: handle, intent=follow|unfollow. */
export async function followAction(fd: FormData) {
  const user = await requireUser();
  const target = repo.getUserByHandle(String(fd.get('handle') ?? ''));
  if (!target || target.id === user.id) return;
  if (fd.get('intent') === 'unfollow') repo.unfollow(user.id, target.id);
  else if (target.profilePublic) repo.follow(user.id, target.id);
  refresh();
}

/** Star or unstar a channel on a public profile. Form fields: channelId, intent=star|unstar. */
export async function starAction(fd: FormData) {
  const user = await requireUser();
  const channel = repo.getChannel(String(fd.get('channelId') ?? ''));
  if (!channel?.userId) return;
  if (fd.get('intent') === 'unstar') {
    repo.unstarChannel(user.id, channel.id);
  } else {
    const owner = repo.getUser(channel.userId);
    const own = owner?.id === user.id;
    // Owners can star their own channel, like on GitHub; others only while the owner's profile is public.
    if (!owner || (!owner.profilePublic && !own)) return;
    repo.starChannel(user.id, channel.id);
    if (!own) await checkMedalsSafely([owner.id]); // Starstruck counts stars from other people only
  }
  refresh();
}

export interface ProfileFormState {
  ok: boolean;
  error: string | null;
  fieldErrors?: Partial<Record<'name' | 'handle' | 'bio' | 'website' | `social${number}`, string>>;
}

export async function saveProfileAction(_prev: ProfileFormState, fd: FormData): Promise<ProfileFormState> {
  const user = await requireUser();
  const name = String(fd.get('name') ?? '').trim();
  const handle = String(fd.get('handle') ?? '')
    .trim()
    .replace(/^@/, '')
    .toLowerCase();
  const bio = String(fd.get('bio') ?? '').trim();
  const profilePublic = fd.get('profilePublic') === 'on';

  const fieldErrors: ProfileFormState['fieldErrors'] = {};
  if (name.length < 1 || name.length > 60) fieldErrors.name = 'Use 1–60 characters.';
  const handleError = validateHandle(handle);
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

  if (!repo.updateProfile(user.id, { name, handle, bio: bio || null, profilePublic, website, socials })) {
    return { ok: false, error: null, fieldErrors: { handle: 'That handle is taken. Try another.' } };
  }
  refresh();
  return { ok: true, error: null };
}

export interface AvatarFormState {
  ok: boolean;
  error: string | null;
}

/** Settings → Public profile: upload a new profile picture (field `avatar`), or remove it (intent=remove). */
export async function avatarAction(_prev: AvatarFormState, fd: FormData): Promise<AvatarFormState> {
  const user = await requireUser();
  if (fd.get('intent') === 'remove') {
    deleteImage(user.avatarUrl);
    repo.setAvatar(user.id, null);
    refresh();
    return { ok: true, error: null };
  }
  const file = fd.get('avatar');
  const saved = await saveImage('avatars', file instanceof File ? file : null);
  if (!saved.ok) return { ok: false, error: saved.error };
  deleteImage(user.avatarUrl);
  repo.setAvatar(user.id, saved.url);
  refresh();
  return { ok: true, error: null };
}
