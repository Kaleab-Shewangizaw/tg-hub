import 'server-only';
import { after } from 'next/server';
import { availableCards, profileSubject, recapYear, warmCards, type CardSubject } from './cards';
import { loadPublicProfile } from './profile';
import { buildRecap } from './recap';
import type * as repo from './repo';

/** A person's card data for a minute: a story asks for ten cards at once, and each would rebuild it. */
const subjects = new Map<string, { at: number; subject: CardSubject }>();
const SUBJECT_TTL = 60_000;

/** The person's own card data, or null when the viewer isn't them (cards are private). */
export function ownCardSubject(handle: string, viewer: repo.UserRecord | null, year: number | null): CardSubject | null {
  if (!viewer) return null;
  const key = `${viewer.id}:${handle.toLowerCase()}:${year ?? ''}`;
  const now = Date.now();
  const hit = subjects.get(key);
  if (hit && now - hit.at < SUBJECT_TTL) return hit.subject;
  const p = loadPublicProfile(handle, viewer, new Date(), year);
  if (!p || p.isBot || !p.isOwner) return null;
  const subject = profileSubject(p);
  subjects.set(key, { at: now, subject });
  for (const [k, v] of subjects) if (now - v.at > SUBJECT_TTL) subjects.delete(k);
  return subject;
}

/** After the owner's profile page is sent, draws their recap cards so the story opens straight away. */
export function warmRecapAfter(handle: string, viewer: repo.UserRecord, year: number) {
  after(() => {
    const subject = ownCardSubject(handle, viewer, year);
    if (!subject) return;
    warmCards(subject, availableCards(subject, buildRecap(subject.dashboard, recapYear(subject.dashboard))));
  });
}
