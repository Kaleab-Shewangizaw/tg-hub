/**
 * Tally's own account, like a GitHub bot account (@dependabot). Tally's bot is
 * an admin of every channel it tracks, so the account is listed as a
 * contributor on every channel page, and its profile lists those channels.
 *
 * Nobody signs in to it: it has no usable password and no linked Telegram
 * account. Admins edit its name, handle, bio, picture and links in
 * Admin → Tally account. It can't be deleted, suspended or made an admin.
 */

export const TALLY_USER_ID = 'tally';
/** Reserved for the Tally account, so nobody else can pass as it. */
export const TALLY_HANDLE = 'tally';

export const isSystemUser = (id: string | null | undefined) => id === TALLY_USER_ID;
