import Link from 'next/link';
import { formatShortDate, type ProviderCapabilities } from '@emberly/core';
import type { ChannelPage } from '@/server/channelPage';
import { availableCards, CARD_KINDS } from '@/server/cards';
import { buildRecap } from '@/server/recap';
import { ActivityGrid } from './ActivityGrid';
import { Avatar } from './Avatar';
import { ChannelReadme } from './ChannelReadme';
import { RecentPosts } from './Dashboard';
import { ChannelPhotoViewer } from './ChannelPhotoViewer';
import { IconEye, IconForward, IconHeart, IconLock, IconStar, IconTelegram, IconUsers } from './icons';
import { monthYear } from './ProfileView';
import { RecapStory } from './RecapStory';
import { StarButton } from './SocialButtons';
import { YearList } from './YearList';

const fmt = (n: number) => n.toLocaleString('en-US');

/**
 * A channel's page, laid out like a GitHub repository: owner / name and the
 * Star button on top, the content in the main column, and an About sidebar
 * with the numbers and the people behind it.
 */
export function ChannelView({ c, capabilities, signedIn, path }: { c: ChannelPage; capabilities: ProviderCapabilities; signedIn: boolean; path: string }) {
  const d = c.dashboard;
  const year = d.grid.year ?? Number(d.today.slice(0, 4));
  const recap = buildRecap(d, year);
  const cards = availableCards(c, recap).map((k) => ({ kind: k, ...CARD_KINDS[k] }));
  return (
    <div className="repo">
      <header className="repo-head">
        <div className="repo-title">
          <ChannelPhotoViewer src={c.photoUrl ?? null} title={c.title} size={96} />
          <h1>
            <Link href={`/u/${c.owner.handle}`} className="repo-owner">
              {c.owner.handle}
            </Link>
            <span className="repo-slash" aria-hidden>
              /
            </span>
            <span className="repo-name">{c.title}</span>
          </h1>
          <span className="chip repo-vis">
            {c.handle ? (
              'Public'
            ) : (
              <>
                <IconLock size={12} /> Private
              </>
            )}
          </span>
        </div>
        <div className="repo-actions">
          <StarButton channelId={c.id} starred={c.starredByViewer} count={c.stars} signedIn={signedIn} />
          {c.handle ? (
            <a href={`https://t.me/${c.handle}`} target="_blank" rel="noopener noreferrer" className="btn btn-sm btn-accent">
              <IconTelegram size={15} /> Open in Telegram
            </a>
          ) : null}
        </div>
      </header>

      <div className="repo-layout">
        <div className="repo-main">
          <ChannelReadme
            channelId={c.id}
            text={c.readme?.text ?? null}
            updated={c.readme ? { at: c.readme.updatedAt, by: c.readme.updatedBy } : null}
            canEdit={c.canEdit}
          />
          <section className="panel" aria-labelledby="ch-act">
            <div className="panel-head">
              <h2 id="ch-act" className="panel-title">
                {fmt(d.grid.totals.posts)} {d.grid.totals.posts === 1 ? 'post' : 'posts'} {d.grid.year ? `in ${d.grid.year}` : 'in the last year'}
              </h2>
              <span className="panel-sub">Tracking since {formatShortDate(d.trackingStart)}</span>
            </div>
            <div className="ag-with-years">
              <ActivityGrid key={d.grid.range.start} grid={d.grid} dayPosts={d.dayPosts} weekGoals={null} today={d.today} overview={d.overview} channels={[{ id: c.id, title: c.title, handle: c.handle, photoUrl: c.photoUrl ?? null }]} milestones={d.milestones} />
              <YearList years={d.years} active={d.grid.year} href={path} />
            </div>
          </section>

          <RecentPosts posts={d.recentPosts} capabilities={capabilities} channel={{ id: c.id, handle: c.handle }} />
        </div>

        <aside className="repo-side" aria-label="About this channel">
          <section className="repo-about">
            <h2 className="repo-side-title">About</h2>
            {c.handle ? (
              <a href={`https://t.me/${c.handle}`} target="_blank" rel="noopener noreferrer" className="repo-link">
                <IconTelegram size={15} /> t.me/{c.handle}
              </a>
            ) : (
              <p className="faint small">A private Telegram channel.</p>
            )}
            <ul className="repo-facts">
              {c.memberCount != null ? (
                <li>
                  <IconUsers size={15} /> <strong>{fmt(c.memberCount)}</strong> {c.memberCount === 1 ? 'subscriber' : 'subscribers'}
                </li>
              ) : null}
              <li>
                <IconStar size={15} /> <strong>{fmt(c.stars)}</strong> {c.stars === 1 ? 'star' : 'stars'}
              </li>
              <li>
                <IconHeart size={15} /> <strong>{fmt(c.totals.reactions)}</strong> reactions
              </li>
              {c.totals.views != null ? (
                <li>
                  <IconEye size={15} /> <strong>{fmt(c.totals.views)}</strong> views
                </li>
              ) : null}
              {c.totals.forwards != null ? (
                <li>
                  <IconForward size={15} /> <strong>{fmt(c.totals.forwards)}</strong> forwards
                </li>
              ) : null}
            </ul>
            <p className="faint small">
              {fmt(c.totals.posts)} posts on record · since {monthYear(c.since)}
            </p>
          </section>

          {cards.length ? (
            <section className="repo-recap" aria-label={`${year} recap`}>
              <RecapStory base={path} year={year} title={c.title} cards={cards} allHref={`${path}/recap${d.grid.year ? `?year=${year}` : ''}`} />
            </section>
          ) : null}

          <section className="repo-people" aria-labelledby="ch-people">
            <h2 id="ch-people" className="repo-side-title">
              Contributors <span className="panel-count mono">{1 + c.contributors.length}</span>
            </h2>
            <ul className="repo-people-list">
              {[{ ...c.owner, label: 'Owner' }, ...c.contributors.map((p) => ({ ...p, label: p.role === 'creator' ? 'Creator' : p.role === 'bot' ? 'Bot' : 'Admin' }))].map((p) => (
                <li key={p.id}>
                  <Link href={`/u/${p.handle}`} className="repo-person">
                    <Avatar name={p.name} seed={p.handle} src={p.avatarUrl} size={32} />
                    <span>
                      <strong>{p.name}</strong>
                      <span className="faint small">
                        @{p.handle} · {p.label}
                      </span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
            {c.otherAdmins > 0 ? (
              <p className="faint small">
                +{c.otherAdmins} more {c.otherAdmins === 1 ? 'admin' : 'admins'} on Telegram
              </p>
            ) : null}
            <p className="faint small repo-people-note">Contributors are the channel’s Telegram admins who have linked a Tally account.</p>
          </section>
        </aside>
      </div>
    </div>
  );
}
