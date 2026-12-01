'use server';

import { refresh } from 'next/cache';
import { requireUser } from '@/server/auth';
import { checkMedalsSafely } from '@/server/notify';
import * as repo from '@/server/repo';
import { saveAvatar, saveProfile, type AvatarFormState, type ProfileFormState } from '@/server/profileEdit';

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

export type { AvatarFormState, ProfileFormState };

/** Settings → Public profile. */
export async function saveProfileAction(_prev: ProfileFormState, fd: FormData): Promise<ProfileFormState> {
  const user = await requireUser();
  const result = saveProfile(user.id, fd);
  if (result.ok) refresh();
  return result;
}

/** Settings → Public profile: upload a new profile picture (field `avatar`), or remove it (intent=remove). */
export async function avatarAction(_prev: AvatarFormState, fd: FormData): Promise<AvatarFormState> {
  const user = await requireUser();
  const result = await saveAvatar(user, fd);
  if (result.ok) refresh();
  return result;
}
