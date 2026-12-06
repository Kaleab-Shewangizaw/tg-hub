import { randomInt } from 'node:crypto';
import type { Metadata } from 'next';
import Link from 'next/link';
import { connection } from 'next/server';
import { Suspense } from 'react';
import { formatLongDate, zonedParts } from '@emberly/core';
import { ChannelStatusChip } from '@/components/ChannelStatus';
import { channelPath } from '@/components/channelPath';
import { OverviewFeed } from '@/components/OverviewFeed';
import { LeftSidebar } from '@/components/OverviewSidebar';
import { CenterDashboard, ProgressCard } from '@/components/TodayDashboard';
import { IconArrow, IconInfo, IconTelegram } from '@/components/icons';
import { FeedTabsNav, FollowingFeed, forYouItems, type FeedTab } from '@/components/FollowingFeed';
import { ForYouFeed } from '@/components/ForYouFeed';
import { LinkTelegramButton } from '@/components/TelegramGate';
import { DashboardSkeleton, PanelSkeleton } from '@/components/Skeletons';
import { requireUser } from '@/server/auth';
import { channelPhotos } from '@/server/channelPhotos';
import { loadContributedDashboard, loadDashboard } from '@/server/dashboard';
import { loadFeed, loadFollowingOnly, loadForYou, loadTrendingPage } from '@/server/feed';
import * as repo from '@/server/repo';

export const metadata: Metadata = { title: 'Overview' };

export default function OverviewPage({ searchParams }: PageProps<'/dashboard'>) {
  return (
    <Suspense fallback={<DashboardSkeleton />}>
      <Overview searchParams={searchParams} />
    </Suspense>
  );
}

function greeting(minutes: number) {
  if (minutes < 5 * 60) return 'Good night';
  if (minutes < 12 * 60) return 'Good morning';
  if (minutes < 18 * 60) return 'Good afternoon';
  return 'Good evening';
}

async function Overview({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await requireUser();
  const { view, before, tab: tabParam } = await searchParams;
  const tab: FeedTab = tabParam === 'following' || tabParam === 'trending' ? tabParam : 'foryou';
  const now = new Date();
  const data = loadDashboard(user, now);
  const { channels, dashboard } = data;
  const first = user.name.split(' ')[0];
  const { minutes } = zonedParts(now, user.settings.timeZone);

  // Channels someone else connected that this person helps run: shown like their own, tagged Contributor.
  const helping = repo.listContributedChannels(user.id);

  // Three columns, like GitHub: your progress, channels and stars on the
  // left; recent activity and the Following feed in the wide middle; what's new and who
  // to follow on the right. A banner, when there is one, spans all three.
  const own = repo.listChannels(user.id);
  const starredAll = repo.listStarredChannels(user.id);
  const starredShown = starredAll.slice(0, 10);
  const photos = channelPhotos([...own, ...helping.map((h) => h.channel), ...starredShown]);
  const side = (c: { id: string; title: string; handle: string | null }, contributor = false) => ({ id: c.id, title: c.title, handle: c.handle, photoUrl: photos.get(c.id) ?? null, contributor });
  // Recent activity: posts per channel over the last 30 days.
  const since = new Date(now.getTime() - 30 * 86_400_000).toISOString();
  const activityRows = (list: { id: string; title: string; handle: string | null }[]) => {
    const counts = repo.recentPostCounts(list.map((c) => c.id), since);
    return list.map((c) => ({ id: c.id, title: c.title, handle: c.handle, photoUrl: photos.get(c.id) ?? null, posts: counts.get(c.id)?.posts ?? 0, lastPostAt: counts.get(c.id)?.lastPostAt ?? null }));
  };
  const frame = (content: React.ReactNode, opts: { progress?: React.ReactNode; banner?: React.ReactNode } = {}) => (
    <>
      {opts.banner ??
        (user.telegramUserId ? null : (
          <div className="contrib-bar" role="note">
            <span>
              <b>Link your Telegram</b> to like posts, star channels and follow people. Each Telegram account counts once, and Tally never sees your phone number or chats.
            </span>
            <LinkTelegramButton />
          </div>
        ))}
      <div className="dboard">
        <LeftSidebar progress={opts.progress} channels={[...channels.map((c) => side(c)), ...helping.map((h) => side(h.channel, true))]} starred={starredShown.map((c) => side(c))} starCount={starredAll.length} />
        <div className="ov-body">
          <div className="ov-main">{content}</div>
          <aside className="ov-rail" aria-label="Trending, channels and people to discover, new followers">
            <OverviewFeed feed={loadFeed(user, now)} />
          </aside>
        </div>
      </div>
    </>
  );
  const postFrom = (list: { title: string; handle: string | null }[]) => {
    const c = list.find((x) => x.handle);
    return c ? { telegramUrl: `https://t.me/${c.handle}`, channelTitle: list.length === 1 ? c.title : null } : { telegramUrl: null, channelTitle: null };
  };
  // The Following feed reads posts live from Telegram, so it streams in after the rest of the page.
  const olderThan = typeof before === 'string' && !Number.isNaN(Date.parse(before)) ? before : null;
  const following = (basePath: string) => (
    <section className="ffeed-section" aria-label="Feed">
      <FeedTabsNav tab={tab} basePath={basePath} />
      <Suspense key={`${tab}:${olderThan ?? ''}`} fallback={<PanelSkeleton rows={2} />}>
        <FeedColumn user={user} tab={tab} before={olderThan} basePath={basePath} />
      </Suspense>
    </section>
  );
  const wanted = typeof view === 'string' ? view : null;
  const helpView =
    helping.length > 0 && (channels.length === 0 || (wanted && wanted !== 'mine'))
      ? loadContributedDashboard(user, helping.find((h) => h.channel.id === wanted)?.channel.id ?? helping[0]!.channel.id, now)
      : null;
  // Switch between your own channels and ones you help run; with nothing to switch to, no tabs.
  const tabs =
    helping.length > 0 && channels.length + helping.length > 1 ? (
      <nav className="dash-views" aria-label="Dashboards">
        {channels.length > 0 ? (
          <Link href="/dashboard" className="dash-view" aria-current={!helpView ? 'page' : undefined}>
            Your channels
          </Link>
        ) : null}
        {helping.map((h) => (
          <Link key={h.channel.id} href={`/dashboard?view=${h.channel.id}`} className="dash-view" aria-current={helpView?.channel.id === h.channel.id ? 'page' : undefined}>
            {h.channel.title}
            <span className="dash-view-tag">Contributor</span>
          </Link>
        ))}
      </nav>
    ) : null;

  if (helpView) {
    const d = helpView.payload.dashboard;
    return frame(
      <>
        <div className="page-head rise">
          <div>
            <p className="eyebrow">{formatLongDate(d.today).replace(/, \d{4}$/, '')}</p>
            <h1>
              {greeting(minutes)}, {first}
            </h1>
          </div>
          <div className="page-head-meta">
            <span className="chip chip-accent" title="You’re a Telegram admin of this channel. It belongs to the account that connected it.">
              {helpView.role === 'creator' ? 'Telegram owner' : 'Contributor'}
            </span>
            {helpView.owner ? (
              <Link href={`/u/${helpView.owner.handle}`} className="chip">
                Connected by {helpView.owner.name}
              </Link>
            ) : null}
            <Link href={channelPath(helpView.channel)} className="chip">
              Channel page
            </Link>
            <span className="chip" title="Goals and streaks follow the schedule of the person who connected the channel.">
              {d.goalLabel}
            </span>
          </div>
        </div>
        {tabs}
        <CenterDashboard channels={activityRows([helpView.channel])} feed={following(`/dashboard?view=${helpView.channel.id}`)} />
      </>,
      {
        progress: <ProgressCard model={d} {...postFrom([helpView.channel])} />,
        banner:
          channels.length === 0 ? (
            <p className="contrib-bar" role="note">
              <span>
                You’re seeing <b>{helpView.channel.title}</b>, a channel you help run.
              </span>
              <Link href="/dashboard/channels">Add your own channel →</Link>
            </p>
          ) : null,
      },
    );
  }

  if (channels.length === 0) {
    return frame(
      <>
      <div className="onboard rise">
        <span className="onboard-icon">
          <IconTelegram size={22} />
        </span>
        <h1>Welcome, {first}</h1>
        <p className="muted">Connect your Telegram channel and Tally will start mapping your posts. It takes about two minutes.</p>
        <div className="onboard-ctas">
          <Link href="/dashboard/channels" className="btn btn-accent btn-lg">
            Connect a channel <IconArrow size={16} />
          </Link>
          <Link href="/demo" className="btn btn-ghost btn-lg">
            Explore the demo
          </Link>
        </div>
      </div>
      {following('/dashboard')}
    </>,
    );
  }

  const attention = channels.find((c) => c.status === 'needs_attention' || c.status === 'pending');

  return frame(
    <>
      <div className="page-head rise">
        <div>
          <p className="eyebrow">{formatLongDate(dashboard.today).replace(/, \d{4}$/, '')}</p>
          <h1>
            {greeting(minutes)}, {first}
          </h1>
        </div>
        <div className="page-head-meta">
          {data.mode === 'development' ? (
            <Link href="/dashboard/channels" className="chip chip-outline" title="No bot token configured. Data comes from the simulator.">
              Simulated
            </Link>
          ) : null}
          <Link href={`/u/${user.handle}`} className="chip">
            View public profile
          </Link>
          {channels.length === 1 && channels[0]!.status !== 'active' ? (
            <Link href="/dashboard/channels">
              <ChannelStatusChip status={channels[0]!.status} />
            </Link>
          ) : null}
          <Link href="/dashboard/settings" className="chip" title="Change your goal">
            {dashboard.goalLabel}
          </Link>
        </div>
      </div>

      {attention ? (
        <p className="banner banner-amber" role="status">
          <IconInfo size={16} /> {attention.title} needs a quick look before it can track posts.
          <Link href="/dashboard/channels">Check setup</Link>
        </p>
      ) : null}

      {tabs}
      <CenterDashboard channels={activityRows(own)} feed={following('/dashboard')} />
    </>,
    { progress: <ProgressCard model={dashboard} {...postFrom(channels)} /> },
  );
}

/** One tab of the feed. Its posts are read live from Telegram, so it streams in after the rest of the page. */
async function FeedColumn({ user, tab, before, basePath }: { user: repo.UserRecord; tab: FeedTab; before: string | null; basePath: string }) {
  if (tab === 'foryou') {
    // A new order on every visit: the seed shuffles posts of similar weight; later batches reuse it.
    await connection();
    const seed = randomInt(2 ** 31);
    const batch = await loadForYou(user, { seed, exclude: new Set() });
    if (batch.posts.length === 0 && batch.done) return <FollowingFeed tab={tab} posts={[]} older={null} basePath={basePath} />;
    const { node, dividerShown } = forYouItems(batch, false);
    return <ForYouFeed initial={node} initialIds={batch.ids} seed={seed} done={batch.done} dividerShown={dividerShown} />;
  }
  const { posts, older } = tab === 'trending' ? { posts: await loadTrendingPage(user), older: null } : await loadFollowingOnly(user, before);
  return <FollowingFeed tab={tab} posts={posts} older={older} basePath={basePath} />;
}
