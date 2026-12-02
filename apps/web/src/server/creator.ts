import 'server-only';
import { cacheTag } from 'next/cache';
import * as repo from './repo';

/**
 * The person who built Tally, credited on the landing page, in Settings and on
 * the legal pages. Admins can change where the name links to (Admin →
 * Overview); pages read it through a cache that a save refreshes at once.
 */
export const CREATOR_NAME = 'Kaleab [Kal_X]';
export const DEFAULT_CREATOR_URL = 'https://kal-x.vercel.app';
export const CREATOR_URL_KEY = 'site.creatorUrl';
export const CREATOR_TAG = 'creator';

export async function creatorUrl(): Promise<string> {
  'use cache';
  cacheTag(CREATOR_TAG);
  return repo.getAppSetting(CREATOR_URL_KEY) || DEFAULT_CREATOR_URL;
}

/** A link worth saving: an absolute http(s) URL. Returns it tidied, or null. */
export function parseCreatorUrl(input: string): string | null {
  try {
    const u = new URL(input.trim());
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.toString().replace(/\/$/, '') : null;
  } catch {
    return null;
  }
}
