import { isProfileColor } from '@/components/profileColors';
import { parseYear } from '@/components/YearList';
import { currentUser } from '@/server/auth';
import { cardResponse } from '@/server/cards';
import { ownCardSubject } from '@/server/cardSubjects';

/**
 * A person's recap card, across all their channels: /u/<handle>/card/story?year=2026.
 * Only for the person themselves: the recap and the cards are private to them.
 * The profile card takes ?color=<id>.
 */
export async function GET(request: Request, { params }: RouteContext<'/u/[handle]/card/[kind]'>) {
  const { handle, kind } = await params;
  const url = new URL(request.url);
  const subject = ownCardSubject(decodeURIComponent(handle), await currentUser(), parseYear(url.searchParams.get('year')));
  if (!subject) return new Response('Not found', { status: 404 });
  const color = url.searchParams.get('color');
  return cardResponse(isProfileColor(color) ? { ...subject, color } : subject, kind, url.searchParams.has('download'));
}
