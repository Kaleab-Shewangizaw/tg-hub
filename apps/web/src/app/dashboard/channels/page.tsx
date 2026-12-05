import type { Metadata } from 'next';
import Link from 'next/link';
import { Suspense } from 'react';
import { simulateAddChannelAction, simulatePostAction, simulateReactionsAction } from '@/app/actions/channels';
import { ChannelFinder } from '@/components/ChannelFinder';
import { DescriptionClaimForm, ImportForm, LinkTelegram, RemoveChannelButton } from '@/components/ChannelForms';
import { ChannelHistory } from '@/components/ChannelHistory';
import { ChannelStatusChip, SourceChip } from '@/components/ChannelStatus';
import { ChannelAvatar } from '@/components/ChannelAvatar';
import { channelPath } from '@/components/channelPath';
import { IconCheck, IconHeart, IconX } from '@/components/icons';
import { PanelSkeleton } from '@/components/Skeletons';
import { StarButton } from '@/components/SocialButtons';
import { isAdmin, requireUser } from '@/server/auth';
import { telegramMode } from '@/server/botSettings';
import { channelPhotos } from '@/server/channelPhotos';
import { descriptionClaimAvailability } from '@/server/descriptionClaim';
import { findChannelsToAdd } from '@/server/findChannels';
import { historyAvailability, historyNextAllowedAt, historyStatus } from '@/server/history';
import { telegramBotUsername } from '@/server/platforms';
import * as repo from '@/server/repo';

export const metadata: Metadata = { title: 'Channels' };

export default function ChannelsPage() {
  return (
    <Suspense fallback={<PanelSkeleton rows={2} />}>
      <Channels />
    </Suspense>
  );
}

function ago(iso: string | null) {
  if (!iso) return '—';
  const mins = Math.round((Date.now() - Date.parse(iso)) / 60_000);
  if (mins < 60) return `${Math.max(1, mins)}m ago`;
  if (mins < 1440) return `${Math.round(mins / 60)}h ago`;
  return `${Math.round(mins / 1440)}d ago`;
}

async function Channels() {
  const user = await requireUser();
  const mode = telegramMode();
  const channels = repo.listChannels(user.id);
  const helping = repo.listContributedChannels(user.id);
  const photos = channelPhotos([...channels, ...helping.map((h) => h.channel)]);
  const stars = repo.channelStars(
    channels.map((c) => c.id),
    user.id,
  );
  const bot = mode === 'live' ? await telegramBotUsername() : 'tally_bot';
  const botName = `@${bot ?? 'tally_bot'}`;
  const linked = !!user.telegramUserId;
  const connected = channels.some((c) => c.status === 'active');
  const history = historyAvailability();
  const historyUnavailable = history.ok ? null : isAdmin(user) ? history.reason : 'Fetching past posts isn’t set up on this server yet. You can still import an export.';
  // Channels the bot is in that Telegram says this person manages, ready to add.
  const found = linked && mode === 'live' ? await findChannelsToAdd(user) : [];
  const byDescription = descriptionClaimAvailability();

  const botSteps = (
    <ol className="steps-v">
      <li className={`step-v ${linked ? 'is-done' : 'is-current'}`}>
        <span className="step-mark">{linked ? <IconCheck size={16} /> : 1}</span>
        <div className="step-body">
          <h3>Link your Telegram</h3>
          {linked ? (
            <div className="step-linked">
              Linked as <strong>{user.telegramName}</strong>
              {user.telegramUsername ? <span className="faint">@{user.telegramUsername}</span> : null}
            </div>
          ) : (
            <>
              <p>This confirms it’s you and lets the bot send your reminders.</p>
              <LinkTelegram mode={mode} linked={linked} />
            </>
          )}
        </div>
      </li>
      <li className={`step-v ${linked ? 'is-current' : ''}`}>
        <span className="step-mark">2</span>
        <div className="step-body">
          <h3>Add {botName} as an admin</h3>
          <p>In your channel: Administrators → Add admin. You can turn every permission off. The bot only reads. Already there? Go to step 3.</p>
          {mode === 'development' && linked ? (
            <form action={simulateAddChannelAction} className="row-form">
              <label htmlFor="sim-title" className="sr-only">
                Channel name
              </label>
              <input id="sim-title" name="title" className="input" placeholder="Channel name" defaultValue="My channel" />
              <button className="btn btn-accent" type="submit">
                Simulate add
              </button>
            </form>
          ) : null}
        </div>
      </li>
      <li className={`step-v ${linked ? 'is-current' : ''}`}>
        <span className="step-mark">3</span>
        <div className="step-body">
          <h3>Add it to your account</h3>
          {mode === 'live' ? (
            linked ? (
              <>
                <p>It usually connects on its own when you add the bot. If it doesn’t, or you removed it from Tally before, add it here:</p>
                <ChannelFinder found={found} botName={botName} />
              </>
            ) : (
              <p>Link your Telegram first, so Tally can check you manage the channel.</p>
            )
          ) : (
            <p>Simulated channels connect automatically.</p>
          )}
        </div>
      </li>
    </ol>
  );

  const setup = (
    <div className="connect-ways">
      <section className="way" aria-labelledby="way-bot">
        <div className="way-head">
          <h3 id="way-bot">Add the bot as an admin</h3>
          <span className="chip chip-mint">Recommended</span>
        </div>
        <ul className="track-list">
          <li>
            <IconCheck size={15} /> New posts and reactions arrive the moment they happen
          </li>
          <li>
            <IconCheck size={15} /> Works for private channels too
          </li>
          <li>
            <IconCheck size={15} /> The channel’s other admins can join it as contributors
          </li>
          <li>
            <IconCheck size={15} /> Read-only: you can turn every admin permission off
          </li>
        </ul>
        {botSteps}
      </section>

      <section className="way" aria-labelledby="way-description">
        <div className="way-head">
          <h3 id="way-description">Or: put a code in the channel’s description</h3>
        </div>
        <p className="small muted">No bot in your channel. Paste a code into the description to show it’s yours, and Tally reads the channel from outside.</p>
        <ul className="track-list">
          <li>
            <IconCheck size={15} /> No admin rights and no Telegram link needed
          </li>
          <li>
            <IconCheck size={15} /> Past posts, views, forwards and reactions, like with the bot
          </li>
          <li className="off">
            <IconX size={15} /> New posts show up within about 5 minutes, not instantly
          </li>
          <li className="off">
            <IconX size={15} /> Public channels only (with an @username)
          </li>
          <li className="off">
            <IconX size={15} /> No contributors: other admins can’t join it
          </li>
        </ul>
        {byDescription.ok ? (
          <DescriptionClaimForm />
        ) : (
          <p className="small faint">{isAdmin(user) || mode === 'development' ? byDescription.reason : 'Not available on this server yet.'}</p>
        )}
        <p className="faint small">Add the bot later and the channel switches to instant updates by itself.</p>
      </section>
    </div>
  );

  return (
    <>
      <div className="page-head rise">
        <div>
          <h1>Channels</h1>
          <p className="page-head-desc">
            {channels.length === 0 ? 'Connect a Telegram channel to start tracking.' : `${channels.length} channel${channels.length === 1 ? '' : 's'} connected.`}
          </p>
        </div>
        {mode === 'development' ? (
          <span className="chip chip-outline" title="No TELEGRAM_BOT_TOKEN set. Every step is simulated.">
            Development mode
          </span>
        ) : null}
      </div>

      <div className="cols">
        <div className="stack">
          {channels.map((c) => (
            <article key={c.id} className="panel ch-card" aria-labelledby={`ch-${c.id}`}>
              <div className="ch-head">
                <ChannelAvatar src={photos.get(c.id)} title={c.title} size={40} />
                <div style={{ minWidth: 0 }}>
                  <p className="ch-title" id={`ch-${c.id}`}>
                    <Link href={channelPath(c)} className="ch-title-link">
                      {c.title}
                    </Link>
                  </p>
                  <p className="faint small">{c.handle ? `@${c.handle}` : 'Private channel'}</p>
                </div>
                <ChannelStatusChip status={c.status} />
                <StarButton channelId={c.id} starred={stars.mine.has(c.id)} count={stars.counts.get(c.id) ?? 0} signedIn />
              </div>
              {c.statusDetail && c.status !== 'active' ? <p className="ch-detail">{c.statusDetail}</p> : null}
              {c.status === 'active' && c.trackedBy === 'description' ? (
                <p className="ch-detail">
                  Connected with a description code: new posts show up within about 5 minutes. Add {botName} as an admin to get them instantly and let the channel’s other admins join as contributors.
                </p>
              ) : null}
              <dl className="ch-stats" style={{ margin: 0 }}>
                <div>
                  <dt>Subscribers</dt>
                  <dd>{c.memberCount != null ? c.memberCount.toLocaleString('en-US') : '—'}</dd>
                </div>
                <div>
                  <dt>Last update</dt>
                  <dd>{ago(c.lastEventAt)}</dd>
                </div>
                <div>
                  <dt>Since</dt>
                  <dd>{new Date(c.connectedAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}</dd>
                </div>
              </dl>
              {mode === 'live' && c.status === 'active' && c.source !== 'simulated' ? <ChannelHistory channelId={c.id} status={historyStatus(c.id)} unavailable={historyUnavailable} waitMinutes={minutesUntil(historyNextAllowedAt(historyStatus(c.id)))} /> : null}
              {mode === 'development' && c.source === 'simulated' ? (
                <div className="sim">
                  <p className="sim-title">Simulator</p>
                  <form action={simulatePostAction} className="row-form">
                    <input type="hidden" name="channelId" value={c.id} />
                    <label htmlFor={`post-${c.id}`} className="sr-only">
                      Post text
                    </label>
                    <input id={`post-${c.id}`} name="text" className="input" placeholder="Write a post…" />
                    <button className="btn" type="submit">
                      Publish
                    </button>
                  </form>
                  <form action={simulateReactionsAction}>
                    <input type="hidden" name="channelId" value={c.id} />
                    <button className="btn btn-ghost btn-sm" type="submit" style={{ justifySelf: 'start' }}>
                      <IconHeart size={14} /> React to latest
                    </button>
                  </form>
                </div>
              ) : null}
              <div className="ch-actions">
                <SourceChip source={c.source} />
                <RemoveChannelButton channelId={c.id} title={c.title} viaDescription={c.trackedBy === 'description'} />
              </div>
            </article>
          ))}

          {helping.length > 0 ? (
            <section className="panel" aria-labelledby="helping-h">
              <div className="panel-head">
                <div>
                  <h2 id="helping-h" className="panel-title">
                    Channels you help run <span className="panel-count mono">{helping.length}</span>
                  </h2>
                  <p className="panel-sub">Connected by someone else. You’re a Telegram admin there, so you’re a contributor: you can see the stats and edit the README.</p>
                </div>
              </div>
              <ul className="helping">
                {helping.map((h) => (
                  <li key={h.channel.id} className="helping-row">
                    <ChannelAvatar src={photos.get(h.channel.id)} title={h.channel.title} size={40} />
                    <div className="helping-main">
                      <p className="helping-title">
                        <Link href={channelPath(h.channel)}>{h.channel.title}</Link>
                        <span className="chip">{h.role === 'creator' ? 'Telegram owner' : 'Contributor'}</span>
                      </p>
                      <p className="faint small">
                        {h.channel.handle ? `@${h.channel.handle} · ` : ''}
                        {h.owner ? (
                          <>
                            connected by <Link href={`/u/${h.owner.handle}`}>{h.owner.name}</Link>
                          </>
                        ) : (
                          'connected by another account'
                        )}
                      </p>
                      <dl className="ch-stats helping-stats">
                        <div>
                          <dt>Posts</dt>
                          <dd>{h.posts.toLocaleString('en-US')}</dd>
                        </div>
                        <div>
                          <dt>Reactions</dt>
                          <dd>{h.reactions.toLocaleString('en-US')}</dd>
                        </div>
                        <div>
                          <dt>Subscribers</dt>
                          <dd>{h.channel.memberCount != null ? h.channel.memberCount.toLocaleString('en-US') : '—'}</dd>
                        </div>
                        <div>
                          <dt>Last post</dt>
                          <dd>{ago(h.lastPostAt)}</dd>
                        </div>
                      </dl>
                    </div>
                    <Link href={channelPath(h.channel)} className="btn btn-ghost btn-sm helping-open">
                      View stats →
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          {connected ? (
            <details className="panel disclosure" open={found.length > 0 || undefined}>
              <summary className="panel-title">Connect another channel{found.length > 0 ? ` · ${found.length} ready to add` : ''}</summary>
              <div className="disclosure-body">{setup}</div>
            </details>
          ) : (
            <section className="panel" aria-label="Setup">
              <div className="panel-head">
                <h2 className="panel-title">Connect a channel</h2>
                <span className="panel-sub">Two ways: pick one</span>
              </div>
              {setup}
            </section>
          )}
        </div>

        <div className="stack">
          <section className="panel" aria-labelledby="import-title">
            <h2 id="import-title" className="panel-title">
              Import past posts
            </h2>
            <p className="muted small" style={{ margin: '4px 0 14px' }}>
              When it’s set up on this server, Tally fetches each channel’s earlier posts by itself (see the channel above). You can also add them from an export of the channel’s history.
            </p>
            <details className="small" style={{ marginBottom: 14 }}>
              <summary className="btn-text small">How do I export?</summary>
              <ol className="howto" style={{ marginTop: 8 }}>
                <li>Telegram Desktop → your channel → ⋮ → Export chat history</li>
                <li>Untick media, choose “JSON”</li>
                <li>
                  Upload <span className="code">result.json</span>
                </li>
              </ol>
              <p className="muted" style={{ marginTop: 10 }}>
                No Telegram Desktop? Run <span className="code">scripts/telegram-history.py</span> on your computer. It signs in as you with Telethon and writes
                the same JSON file, including reactions.
              </p>
            </details>
            <ImportForm />
          </section>

          <section className="panel" aria-labelledby="tracked-title">
            <h2 id="tracked-title" className="panel-title" style={{ marginBottom: 12 }}>
              What’s tracked
            </h2>
            <ul className="track-list">
              <li>
                <IconCheck size={15} /> Every new post
              </li>
              <li>
                <IconCheck size={15} /> Reactions on posts
              </li>
              <li title="Read when channel history is fetched; each fetch refreshes them.">
                <IconCheck size={15} /> Views and forwards, from history fetches
              </li>
              <li className="off" title="Telegram doesn’t share comment counts with bots.">
                <IconX size={15} /> Comments (not shared by Telegram)
              </li>
            </ul>
            <p className="faint small" style={{ marginTop: 14, paddingTop: 12, borderTop: '1px solid var(--line)' }}>
              Read-only. The bot never posts, edits or deletes anything.
            </p>
          </section>
        </div>
      </div>
    </>
  );
}

/** Whole minutes until an instant (at least 1), or null when it's unset. */
function minutesUntil(iso: string | null): number | null {
  return iso ? Math.max(1, Math.ceil((Date.parse(iso) - Date.now()) / 60_000)) : null;
}
