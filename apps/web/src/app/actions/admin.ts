'use server';

import { refresh, updateTag } from 'next/cache';
import { redirect } from 'next/navigation';
import { isAdmin, requireAdmin } from '@/server/auth';
import { CREATOR_LINK_KEYS, CREATOR_TAG, DEFAULT_CREATOR_URL, parseCreatorUrl, type CreatorLink } from '@/server/creator';
import { validateHandle } from '@/server/handles';
import { saveAvatar, saveProfile, type AvatarFormState, type ProfileFormState } from '@/server/profileEdit';
import * as repo from '@/server/repo';
import { isSystemUser, TALLY_USER_ID } from '@/server/system';
import { deleteImage } from '@/server/uploads';

/**
 * Admin actions. Every one re-checks admin rights on the server, refuses to
 * let an admin lock themselves out, and writes an audit-log entry.
 */

const field = (fd: FormData, key: string) => String(fd.get(key) ?? '').trim();

/** The account an action is for. The Tally account is edited only in Admin → Tally account, never suspended, deleted or promoted. */
async function target(fd: FormData) {
  const admin = await requireAdmin();
  const id = field(fd, 'userId');
  const user = isSystemUser(id) ? null : repo.getUser(id);
  return { admin, user };
}

function log(admin: repo.UserRecord, action: string, user: { id: string; name: string; handle: string } | null, detail?: string) {
  repo.addAdminLog({ adminId: admin.id, adminName: admin.name, action, targetId: user?.id, targetLabel: user ? `${user.name} (@${user.handle})` : null, detail });
}

export async function setRoleAction(fd: FormData) {
  const { admin, user } = await target(fd);
  if (!user || user.id === admin.id) return;
  const role: repo.UserRole = field(fd, 'role') === 'admin' ? 'admin' : 'user';
  repo.setUserRole(user.id, role);
  log(admin, role === 'admin' ? 'Made admin' : 'Removed admin', user);
  refresh();
}

export async function setSuspendedAction(fd: FormData) {
  const { admin, user } = await target(fd);
  if (!user || user.id === admin.id) return;
  const suspend = field(fd, 'suspend') === '1';
  if (suspend && isAdmin(user)) return; // Remove admin rights first.
  repo.setUserSuspended(user.id, suspend);
  log(admin, suspend ? 'Suspended' : 'Reinstated', user);
  refresh();
}

export async function revokeSessionsAction(fd: FormData) {
  const { admin, user } = await target(fd);
  if (!user || user.id === admin.id) return;
  const n = repo.revokeUserSessions(user.id);
  log(admin, 'Signed out everywhere', user, `${n} session${n === 1 ? '' : 's'}`);
  refresh();
}

export interface AdminEditState {
  ok: boolean;
  error: string | null;
}

export async function updateUserAction(_prev: AdminEditState, fd: FormData): Promise<AdminEditState> {
  const { admin, user } = await target(fd);
  if (!user) return { ok: false, error: 'That account no longer exists.' };
  const name = field(fd, 'name');
  const email = field(fd, 'email');
  const handle = field(fd, 'handle').replace(/^@/, '').toLowerCase();
  if (name.length < 1 || name.length > 60) return { ok: false, error: 'Name must be 1–60 characters.' };
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { ok: false, error: 'Enter a valid email address.' };
  const handleError = validateHandle(handle);
  if (handleError) return { ok: false, error: handleError };
  const error = repo.adminUpdateUser(user.id, { name, email, handle });
  if (error) return { ok: false, error };
  const changed = [name !== user.name && 'name', email.toLowerCase() !== user.email.toLowerCase() && 'email', handle !== user.handle && 'handle'].filter(Boolean);
  if (changed.length) log(admin, 'Edited profile', { id: user.id, name, handle }, `Changed ${changed.join(', ')}`);
  refresh();
  return { ok: true, error: null };
}

export interface DeleteUserState {
  error: string | null;
}

export async function deleteUserAction(_prev: DeleteUserState, fd: FormData): Promise<DeleteUserState> {
  const { admin, user } = await target(fd);
  if (!user) redirect('/admin/users');
  if (user.id === admin.id) return { error: 'You can’t delete your own account here.' };
  if (field(fd, 'confirm').replace(/^@/, '').toLowerCase() !== user.handle) return { error: `Type ${user.handle} to confirm.` };
  deleteImage(user.avatarUrl);
  repo.deleteUser(user.id);
  log(admin, 'Deleted account', user, user.email);
  redirect('/admin/users');
}

export async function channelAction(fd: FormData) {
  const admin = await requireAdmin();
  const channel = repo.getChannel(field(fd, 'channelId'));
  if (!channel) return;
  const owner = channel.userId ? repo.getUser(channel.userId) : null;
  const label = { id: channel.id, name: channel.title, handle: channel.handle ?? channel.externalId };
  if (field(fd, 'intent') === 'delete') {
    repo.deleteChannel(channel.id);
    log(admin, 'Deleted channel', label, owner ? `Owned by @${owner.handle}` : 'Unclaimed');
  } else if (field(fd, 'intent') === 'release' && owner) {
    repo.releaseChannel(channel.id);
    log(admin, 'Released channel', label, `From @${owner.handle}`);
  } else if (field(fd, 'intent') === 'assign' && !owner) {
    const to = repo.getUserByHandle(field(fd, 'handle').trim().replace(/^@/, ''));
    if (to && !isSystemUser(to.id) && repo.assignChannel(channel.id, to.id)) log(admin, 'Gave channel', label, `To @${to.handle}`);
  }
  refresh();
}

// ─── Tally's own account (see server/system.ts) ──────────────────────────────

export async function saveTallyProfileAction(_prev: ProfileFormState, fd: FormData): Promise<ProfileFormState> {
  const admin = await requireAdmin();
  const before = repo.getUser(TALLY_USER_ID);
  if (!before) return { ok: false, error: 'The Tally account is missing. Restart the server to recreate it.' };
  const result = saveProfile(TALLY_USER_ID, fd);
  if (result.ok && result.saved) {
    const v = result.saved;
    const changed = [
      v.name !== before.name && 'name',
      v.handle !== before.handle && 'handle',
      v.bio !== before.bio && 'bio',
      v.profilePublic !== before.profilePublic && 'visibility',
      (v.website !== before.website || v.socials.join() !== before.socials.join()) && 'links',
    ].filter(Boolean);
    if (changed.length) log(admin, 'Edited Tally account', { id: TALLY_USER_ID, name: v.name, handle: v.handle }, `Changed ${changed.join(', ')}`);
    refresh();
  }
  return result;
}

export async function tallyAvatarAction(_prev: AvatarFormState, fd: FormData): Promise<AvatarFormState> {
  const admin = await requireAdmin();
  const tally = repo.getUser(TALLY_USER_ID);
  if (!tally) return { ok: false, error: 'The Tally account is missing. Restart the server to recreate it.' };
  const result = await saveAvatar(tally, fd);
  if (result.ok) {
    log(admin, fd.get('intent') === 'remove' ? 'Removed Tally’s picture' : 'Changed Tally’s picture', tally);
    refresh();
  }
  return result;
}

export type CreatorLinkState = { ok: boolean; message: string | null; error: string | null };

const LINK_NAMES: Record<CreatorLink, string> = { builtBy: 'Built by link', contact: 'Contact link' };

/**
 * Admin → Overview: the "Built by" link (landing page) or the contact link
 * (the legal pages' "here"); `which` says which. `intent=reset` restores the default.
 */
export async function saveCreatorLinkAction(_prev: CreatorLinkState, fd: FormData): Promise<CreatorLinkState> {
  const admin = await requireAdmin();
  const which: CreatorLink = field(fd, 'which') === 'contact' ? 'contact' : 'builtBy';
  const key = CREATOR_LINK_KEYS[which];
  const before = repo.getAppSetting(key) || DEFAULT_CREATOR_URL;
  let next: string;
  if (field(fd, 'intent') === 'reset') {
    repo.setAppSetting(key, null);
    next = DEFAULT_CREATOR_URL;
  } else {
    const url = parseCreatorUrl(field(fd, 'url'));
    if (!url) return { ok: false, message: null, error: 'Enter a full web address, starting with https://' };
    repo.setAppSetting(key, url);
    next = url;
  }
  updateTag(CREATOR_TAG);
  if (next !== before) log(admin, `Changed ${LINK_NAMES[which].toLowerCase()}`, null, `${before} → ${next}`);
  refresh();
  return { ok: true, message: 'Saved.', error: null };
}
