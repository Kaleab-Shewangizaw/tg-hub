import 'server-only';
import { cacheTag } from 'next/cache';
import * as repo from './repo';

/**
 * The person who built Tally. Two links, set separately in Admin → Overview:
 *  - "built by": where the landing page's "Built by" credit goes;
 *  - "contact": where the legal pages' "contact … here" links go.
 * Elsewhere the name is plain text. Pages read the links through a cache that
 * a save refreshes at once.
 */
export const CREATOR_NAME = 'Kaleab [Kal_X]';
export const DEFAULT_CREATOR_URL = 'https://kal-x.vercel.app';
export const CREATOR_TAG = 'creator';

export type CreatorLink = 'builtBy' | 'contact';
export const CREATOR_LINK_KEYS: Record<CreatorLink, string> = { builtBy: 'site.creatorUrl', contact: 'site.contactUrl' };

export function creatorLinkSetting(which: CreatorLink): string | null {
  return repo.getAppSetting(CREATOR_LINK_KEYS[which]);
}

export async function creatorUrl(): Promise<string> {
  'use cache';
  cacheTag(CREATOR_TAG);
  return creatorLinkSetting('builtBy') || DEFAULT_CREATOR_URL;
}

export async function contactUrl(): Promise<string> {
  'use cache';
  cacheTag(CREATOR_TAG);
  return creatorLinkSetting('contact') || DEFAULT_CREATOR_URL;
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
