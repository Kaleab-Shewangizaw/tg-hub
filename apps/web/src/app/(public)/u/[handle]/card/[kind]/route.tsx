import { isProfileColor } from '@/components/profileColors';
import { parseYear } from '@/components/YearList';
import { currentUser } from '@/server/auth';
import { cardResponse, profileSubject, type CardSubject } from '@/server/cards';
import { loadPublicProfile } from '@/server/profile';

/** The person's data for a minute: a story asks for ten cards at once, and each would rebuild it. */
const subjects = new Map<string, { at: number; subject: CardSubject }>();
const SUBJECT_TTL = 60_000;

/**
 * A person's recap card, across all their channels: /u/<handle>/card/story?year=2026.
 * Only for the person themselves: the recap and the cards are private to them.
 * The profile card takes ?color=<id>.
 */
export async function GET(request: Request, { params }: RouteContext<'/u/[handle]/card/[kind]'>) {
  const { handle, kind } = await params;
  const url = new URL(request.url);
  const viewer = await currentUser();
  if (!viewer) return new Response('Not found', { status: 404 });
  const year = parseYear(url.searchParams.get('year'));
  const key = `${viewer.id}:${decodeURIComponent(handle).toLowerCase()}:${year ?? ''}`;
  const now = Date.now();
  let hit = subjects.get(key);
  if (!hit || now - hit.at > SUBJECT_TTL) {
    const p = loadPublicProfile(decodeURIComponent(handle), viewer, new Date(), year);
    if (!p || p.isBot || !p.isOwner) return new Response('Not found', { status: 404 });
    hit = { at: now, subject: profileSubject(p) };
    subjects.set(key, hit);
    for (const [k, v] of subjects) if (now - v.at > SUBJECT_TTL) subjects.delete(k);
  }
  const color = url.searchParams.get('color');
  const subject = isProfileColor(color) ? { ...hit.subject, color } : hit.subject;
  return cardResponse(subject, kind, url.searchParams.has('download'));
}
