import Link from 'next/link';
import { formatShortDate } from '@emberly/core';
import { profileSubject } from '@/server/cards';
import type { PublicProfile } from '@/server/profile';
import { AchievementBadge } from './AchievementBadge';
import { ActivityGrid } from './ActivityGrid';
import { ChannelAvatar } from './ChannelAvatar';
import { channelPath } from './channelPath';
import { SocialIcon } from './SocialIcon';
import { recapCards } from './RecapPageView';
import { RecapStory } from './RecapStory';
import { ProfileCardButton } from './ProfileCardButton';
import { defaultProfileColor } from './profileColors';
import { PLATFORM_NAME, platformOf, socialLabel } from './socials';
import { Avatar } from './Avatar';
import { HiddenChip } from './ChannelVisibility';
import { IconCalendar, IconFlame, IconLock, IconStar, IconTelegram, IconUsers } from './icons';
import { FollowButton, StarButton } from './SocialButtons';
import { YearList } from './YearList';

export const monthYear = (iso: string) => new Date(iso).toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });

const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`;

export function ProfileView({ p, signedIn }: { p: PublicProfile; signedIn: boolean }) {
  const d = p.dashboard;
  const unit = d.streaks.unit === 'week' ? 'week' : 'day';
  const earned = d.medals.filter((m) => m.earned);
  const joined = monthYear(p.joinedAt);
  const recap = p.isOwner && !p.isBot ? recapCards(profileSubject(p)) : null;

  return (
    <div className="profile">
      <aside className="profile-side" aria-label="About">
        <Avatar name={p.name} seed={p.handle} src={p.avatarUrl} size={112} className="profile-avatar" />
        <div className="profile-names">
          <h1>{p.name}</h1>
          <p>
            @{p.handle}
            {p.isBot ? (
              <span className="chip chip-outline profile-bot" title="Tally’s own account. Its bot is an admin of every channel it tracks.">
                Bot
              </span>
            ) : null}
          </p>
        </div>
        {p.bio ? <p className="profile-bio">{p.bio}</p> : null}
        <div className="profile-cta">
          {p.isOwner ? (
            <Link href="/dashboard/settings#profile" className="btn btn-ghost">
              Edit profile
            </Link>
          ) : (
            <FollowButton handle={p.handle} following={p.viewerFollows} signedIn={signedIn} />
          )}
          {/* The profile card and the recap are the person's own. */}
          {p.isOwner && !p.isBot ? <ProfileCardButton handle={p.handle} fallback={defaultProfileColor(p.handle)} /> : null}
        </div>
        <ul className="profile-meta">
          <li>
            <IconUsers size={15} />
            <Link href={`/u/${p.handle}/followers`}>
              <strong>{p.followers.toLocaleString('en-US')}</strong> {p.followers === 1 ? 'follower' : 'followers'}
            </Link>
            <span aria-hidden>·</span>
            <Link href={`/u/${p.handle}/following`}>
              <strong>{p.following.toLocaleString('en-US')}</strong> following
            </Link>
          </li>
          <li>
            <IconStar size={15} /> <span>{plural(p.stars, 'star')} on channels</span>
          </li>
          {p.creatorSince ? (
            <li>
              <IconTelegram size={15} /> <span>Creator since {monthYear(p.creatorSince)}</span>
            </li>
          ) : null}
          <li>
            <IconCalendar size={15} /> <span>Joined Tally {joined}</span>
          </li>
          {p.website ? (
            <li>
              <SocialIcon platform="website" />
              <a href={p.website} target="_blank" rel="me nofollow noopener noreferrer" className="profile-link">
                {socialLabel(p.website)}
              </a>
            </li>
          ) : null}
          {p.socials.map((url) => {
            const platform = platformOf(url);
            return (
              <li key={url}>
                <SocialIcon platform={platform} />
                <a href={url} target="_blank" rel="me nofollow noopener noreferrer" className="profile-link" aria-label={`${PLATFORM_NAME[platform]}: ${socialLabel(url)}`}>
                  {socialLabel(url)}
                </a>
              </li>
            );
          })}
        </ul>

        {recap?.cards.length ? (
          <div className="profile-recap">
            <RecapStory base={`/u/${p.handle}`} year={recap.year} title={p.name} cards={recap.cards} allHref={recap.allHref} />
          </div>
        ) : null}

        {earned.length > 0 ? (
          <section className="profile-achievements" aria-labelledby="pmed">
            <h2 id="pmed" className="profile-side-title">
              Achievements <span className="panel-count mono">{earned.length}</span>
            </h2>
            <ul className="achievement-grid">
              {earned.map((m) => (
                <li key={m.id}>
                  <AchievementBadge m={m} isOwner={p.isOwner} />
                </li>
              ))}
            </ul>
          </section>
        ) : null}
      </aside>

      <div className="profile-main">
        {p.isOwner && !p.isPublic ? (
          <p className="banner">
            <IconLock size={16} /> Your profile is private. Only you can see this page.
            <Link href="/dashboard/settings#profile">Change</Link>
          </p>
        ) : null}

        {p.isBot ? null : (
        <dl className="profile-stats">
          <div className="pstat is-streak">
            <dt>
              <IconFlame size={14} /> Current streak
            </dt>
            <dd>
              {d.streaks.current}
              <span>{d.streaks.current === 1 ? unit : `${unit}s`}</span>
            </dd>
          </div>
          <div className="pstat">
            <dt>Best streak</dt>
            <dd>
              {d.streaks.best}
              <span>{d.streaks.best === 1 ? unit : `${unit}s`}</span>
            </dd>
          </div>
          <div className="pstat">
            <dt>Posts</dt>
            <dd>{d.totals.posts.toLocaleString('en-US')}</dd>
          </div>
          <div className="pstat">
            <dt>Medals</dt>
            <dd>
              {earned.length}
            </dd>
          </div>
        </dl>
        )}

        <section className="panel" aria-labelledby="pch">
          <div className="panel-head">
            <h2 id="pch" className="panel-title">
              Channels {p.channels.length > 1 ? <span className="panel-count mono">{p.channels.length}</span> : null}
            </h2>
            {p.channels.length > 0 ? (
              <Link href={`/u/${p.handle}/channels`} className="link-arrow">
                All channels →
              </Link>
            ) : null}
          </div>
          {p.channels.length === 0 ? (
            <p className="empty small">{p.isBot ? 'Not tracking any public channels yet.' : 'No channels connected yet.'}</p>
          ) : (
            <ul className="pchannels">
              {p.channels.map((c) => (
                <li key={c.id}>
                  <ChannelAvatar src={c.photoUrl} title={c.title} size={36} />
                  <div className="pchannel-text">
                    <span className="pchannel-line">
                      <Link href={channelPath(c)} className="pchannel-title">
                        {c.title}
                      </Link>
                      {c.contributor ? (
                        <span className="chip chip-accent pchannel-tag" title={`${p.name} helps run this channel. ${c.contributor.ownerName} connected it.`}>
                          Contributor
                        </span>
                      ) : null}
                      {c.hidden ? <HiddenChip /> : null}
                    </span>
                    <span className="faint small">
                      {c.handle ? `@${c.handle}` : 'Private channel'}
                      {c.memberCount != null ? ` · ${plural(c.memberCount, 'subscriber')}` : ''} · since {monthYear(c.since)}
                      {c.contributor ? (
                        <>
                          {' · '}by <Link href={`/u/${c.contributor.ownerHandle}`}>{c.contributor.ownerName}</Link>
                        </>
                      ) : null}
                    </span>
                  </div>
                  <StarButton channelId={c.id} starred={c.starredByViewer} count={c.stars} signedIn={signedIn} />
                </li>
              ))}
            </ul>
          )}
        </section>

        {p.isBot ? null : (
        <section className="panel" aria-labelledby="pact">
          <div className="panel-head">
            <h2 id="pact" className="panel-title">
              {plural(d.grid.totals.posts, 'post')} {d.grid.year ? `in ${d.grid.year}` : 'in the last year'}
            </h2>
            <span className="panel-sub">Tracking since {formatShortDate(d.trackingStart)}</span>
          </div>
          <div className="ag-with-years">
            <ActivityGrid key={d.grid.range.start} grid={d.grid} dayPosts={d.dayPosts} weekGoals={d.weekGoals} today={d.today} overview={d.overview} channels={p.channels} milestones={d.milestones} />
            <YearList years={d.years} active={d.grid.year} href={`/u/${p.handle}`} />
          </div>
        </section>
        )}
      </div>
    </div>
  );
}
