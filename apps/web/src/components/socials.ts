/**
 * Profile links, like GitHub's: one website and up to four social accounts.
 * Stored as normalised https URLs; the platform and the label shown on the
 * profile ("@name" for known platforms) are worked out from the URL.
 */

export const MAX_SOCIALS = 4;
const MAX_URL = 200;

export type SocialPlatform = 'x' | 'telegram' | 'instagram' | 'youtube' | 'linkedin' | 'github' | 'tiktok' | 'facebook' | 'reddit' | 'link';

const HOSTS: [RegExp, SocialPlatform][] = [
  [/^(x|twitter)\.com$/, 'x'],
  [/^(t|telegram)\.me$/, 'telegram'],
  [/^instagram\.com$/, 'instagram'],
  [/^(youtube\.com|youtu\.be)$/, 'youtube'],
  [/^linkedin\.com$/, 'linkedin'],
  [/^github\.com$/, 'github'],
  [/^tiktok\.com$/, 'tiktok'],
  [/^(facebook|fb)\.com$/, 'facebook'],
  [/^((old|new|np)\.)?reddit\.com$/, 'reddit'],
];

export const PLATFORM_NAME: Record<SocialPlatform, string> = {
  x: 'X',
  telegram: 'Telegram',
  instagram: 'Instagram',
  youtube: 'YouTube',
  linkedin: 'LinkedIn',
  github: 'GitHub',
  tiktok: 'TikTok',
  facebook: 'Facebook',
  reddit: 'Reddit',
  link: 'Link',
};

/** Accepts "example.com/me" or a full URL. Returns the https/http URL, or an error message. */
export function normalizeUrl(input: string): { url: string } | { error: string } {
  const raw = input.trim();
  if (raw.length > MAX_URL) return { error: `Keep links under ${MAX_URL} characters.` };
  const withScheme = /^[a-z][a-z0-9+.-]*:/i.test(raw) ? raw : `https://${raw.replace(/^\/+/, '')}`;
  let u: URL;
  try {
    u = new URL(withScheme);
  } catch {
    return { error: 'That doesn’t look like a link.' };
  }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return { error: 'Links must start with https://.' };
  if (!u.hostname.includes('.') || u.username || u.password) return { error: 'That doesn’t look like a link.' };
  return { url: u.toString().replace(/\/$/, '') };
}

const hostOf = (url: string) => new URL(url).hostname.replace(/^(www\.|m\.|mobile\.)/, '').toLowerCase();

export function platformOf(url: string): SocialPlatform {
  const host = hostOf(url);
  return HOSTS.find(([re]) => re.test(host))?.[1] ?? 'link';
}

/** "@name" for known platforms, "example.com/path" otherwise. */
export function socialLabel(url: string): string {
  const u = new URL(url);
  const platform = platformOf(url);
  const parts = u.pathname.split('/').filter(Boolean);
  // Reddit has its own convention: u/name for people, r/name for communities.
  if (platform === 'reddit' && parts.length >= 2 && /^(u|user|r)$/i.test(parts[0]!)) {
    return `${parts[0]!.toLowerCase() === 'r' ? 'r' : 'u'}/${decodeURIComponent(parts[1]!)}`;
  }
  if (platform !== 'link' && parts.length) {
    const first = platform === 'linkedin' && (parts[0] === 'in' || parts[0] === 'company') ? parts[1] : parts[0];
    if (first) return first.startsWith('@') ? decodeURIComponent(first) : `@${decodeURIComponent(first)}`;
  }
  return `${hostOf(url)}${u.pathname === '/' ? '' : u.pathname}`.replace(/\/$/, '');
}
