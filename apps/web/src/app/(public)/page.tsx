import { randomInt } from 'node:crypto';
import type { Metadata } from 'next';
import Link from 'next/link';
import { connection } from 'next/server';
import { Suspense } from 'react';
import { forYouItems } from '@/components/FollowingFeed';
import { ForYouFeed } from '@/components/ForYouFeed';
import { IconArrow, IconTelegram } from '@/components/icons';
import { PanelSkeleton } from '@/components/Skeletons';
import { config } from '@/server/config';
import { loadForYou } from '@/server/feed';

// The share card comes from opengraph-image.tsx in the app folder.
export const metadata: Metadata = { alternates: { canonical: '/' }, openGraph: { url: '/', siteName: 'Tally', type: 'website' } };

/**
 * The home page, for visitors who aren't signed in (signed-in visitors go
 * straight to their dashboard, see proxy.ts): the feed of public channels'
 * posts, ranked like For you, with a way in beside it.
 */
export default function HomePage() {
  return (
    <div className="home ov-body">
      <Suspense fallback={null}>
        <StructuredData />
      </Suspense>
      <div className="ov-main">
        <section className="home-intro rise" aria-labelledby="home-h">
          <div>
            <h1 id="home-h">What Telegram channels are posting</h1>
            <p className="muted">Posts from public channels on Tally. Sign up to like posts, star channels and follow the people behind them.</p>
          </div>
          <Link href="/sign-up" className="btn btn-tg">
            <IconTelegram size={16} /> Join with Telegram
          </Link>
        </section>
        <section className="ffeed-section" aria-label="Feed">
          <Suspense fallback={<PanelSkeleton rows={3} />}>
            <Feed />
          </Suspense>
        </section>
      </div>
      <aside className="ov-rail" aria-label="About Tally">
        <div className="panel home-join">
          <h2 className="panel-title">New to Tally?</h2>
          <p className="small muted">Join with Telegram in a few seconds to like, star and follow. Tally gets your name and @username, never your phone number or chats.</p>
          <Link href="/sign-up" className="btn btn-tg">
            <IconTelegram size={16} /> Sign up with Telegram
          </Link>
          <p className="small muted">
            Already have an account? <Link href="/sign-in">Sign in</Link>
          </p>
        </div>
        <div className="panel home-join">
          <h2 className="panel-title">Run a Telegram channel?</h2>
          <p className="small muted">Tally turns every post into a square on a calendar: streaks, views, reactions and a gentle reminder when you need one.</p>
          <Link href="/demo" className="btn btn-ghost">
            See the demo <IconArrow size={15} />
          </Link>
        </div>
        <nav className="home-links small" aria-label="More">
          <Link href="/trending">Trending</Link>
          <Link href="/explore">Explore channels</Link>
        </nav>
      </aside>
    </div>
  );
}

async function Feed() {
  await connection();
  const seed = randomInt(2 ** 31);
  const batch = await loadForYou(null, { seed, exclude: new Set() });
  if (batch.posts.length === 0 && batch.done) {
    return (
      <p className="ffeed-empty panel muted">
        No posts yet. <Link href="/explore">Explore channels</Link>
      </p>
    );
  }
  const { node, dividerShown } = forYouItems(batch, false);
  return <ForYouFeed initial={node} initialIds={batch.ids} seed={seed} done={batch.done} dividerShown={dividerShown} trackSeen={false} />;
}

/**
 * What search engines read about the site: its name (for the result title)
 * and what the app does.
 */
async function StructuredData() {
  await connection();
  const url = `${config.appUrl.replace(/\/$/, '')}/`;
  const description = 'Tally is where Telegram channels show up: a feed of public channels’ posts, and streaks and stats for the people who run them.';
  const data = [
    { '@context': 'https://schema.org', '@type': 'WebSite', name: 'Tally', url, description },
    { '@context': 'https://schema.org', '@type': 'WebApplication', name: 'Tally', url, description, applicationCategory: 'SocialNetworkingApplication', operatingSystem: 'Web', browserRequirements: 'Requires a modern web browser' },
  ];
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(data).replace(/</g, '\\u003c') }} />;
}
