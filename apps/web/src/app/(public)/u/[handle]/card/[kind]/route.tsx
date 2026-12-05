import { parseYear } from '@/components/YearList';
import { currentUser } from '@/server/auth';
import { cardResponse, profileSubject } from '@/server/cards';
import { loadPublicProfile } from '@/server/profile';

/** A person's recap card, across all their channels: /u/<handle>/card/story?year=2026. Same visibility as the profile. */
export async function GET(request: Request, { params }: RouteContext<'/u/[handle]/card/[kind]'>) {
  const { handle, kind } = await params;
  const url = new URL(request.url);
  const viewer = await currentUser();
  const p = loadPublicProfile(decodeURIComponent(handle), viewer, new Date(), parseYear(url.searchParams.get('year')));
  if (!p || p.isBot) return new Response('Not found', { status: 404 });
  return cardResponse(profileSubject(p), kind, url.searchParams.has('download'));
}
