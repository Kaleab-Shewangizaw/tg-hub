import { parseYear } from '@/components/YearList';
import { currentUser } from '@/server/auth';
import { cardResponse, channelSubject } from '@/server/cards';
import { loadChannelPage } from '@/server/channelPage';

/**
 * A channel's recap card as a PNG: /c/<ref>/card/story?year=2026. Add
 * &download=1 to save it as a file instead of showing it. Same visibility as
 * the channel page.
 */
export async function GET(request: Request, { params }: RouteContext<'/c/[ref]/card/[kind]'>) {
  const { ref, kind } = await params;
  const url = new URL(request.url);
  const viewer = await currentUser();
  const c = loadChannelPage(decodeURIComponent(ref), viewer, new Date(), parseYear(url.searchParams.get('year')));
  if (!c) return new Response('Not found', { status: 404 });
  return cardResponse(channelSubject(c), kind, url.searchParams.has('download'));
}
