import Link from 'next/link';
import type { ActivityGrid } from '@emberly/core';
import { ChannelAvatar } from './ChannelAvatar';
import { channelPath } from './channelPath';
import { GridPreview } from './GridPreview';
import { monthYear } from './ProfileView';
import { StarButton } from './SocialButtons';

const fmt = (n: number) => n.toLocaleString('en-US');

function lastPost(iso: string | null): string {
  if (!iso) return 'No posts yet';
  const days = Math.floor((Date.now() - Date.parse(iso)) / 86_400_000);
  return days <= 0 ? 'Posted today' : days === 1 ? 'Posted yesterday' : days < 30 ? `Posted ${days} days ago` : `Last post ${monthYear(iso)}`;
}

export interface ChannelCardData {
  id: string;
  title: string;
  photoUrl: string | null;
  handle: string | null;
  memberCount: number | null;
  stars: number;
  starredByViewer: boolean;
  posts: number;
  since: string;
  lastPostAt: string | null;
  grid: ActivityGrid;
}

/**
 * A channel with its stats and activity grid: on a creator's Channels page and
 * on Explore. `byline` follows the t.me link (who connected it); `tag` sits
 * next to the title (e.g. Contributor).
 */
export function ChannelCard({ c, index, signedIn, byline, tag }: { c: ChannelCardData; index: number; signedIn: boolean; byline?: React.ReactNode; tag?: React.ReactNode }) {
  return (
    <li className="cc-card" style={{ ['--i' as string]: index }}>
      <div className="cc-head">
        <ChannelAvatar src={c.photoUrl} title={c.title} size={44} />
        <div className="cc-names">
          <span className="pchannel-line">
            <Link href={channelPath(c)} className="cc-title">
              {c.title}
            </Link>
            {tag}
          </span>
          <span className="faint small">
            {c.handle ? `t.me/${c.handle}` : 'Private channel'}
            {byline ? <>{' · '}{byline}</> : null}
          </span>
        </div>
        <StarButton channelId={c.id} starred={c.starredByViewer} count={c.stars} signedIn={signedIn} />
      </div>

      <dl className="cc-stats">
        <div>
          <dt>Since</dt>
          <dd>{monthYear(c.since)}</dd>
        </div>
        <div>
          <dt>Posts tracked</dt>
          <dd className="mono">{fmt(c.posts)}</dd>
        </div>
        <div>
          <dt>Subscribers</dt>
          <dd className="mono">{c.memberCount != null ? fmt(c.memberCount) : '—'}</dd>
        </div>
      </dl>

      <div className="cc-grid">
        <GridPreview grid={c.grid} weeks={26} />
      </div>
      <p className="faint small">{lastPost(c.lastPostAt)}</p>
    </li>
  );
}
