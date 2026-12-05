import type { Metadata } from 'next';
import { Suspense } from 'react';
import { AnnouncementForm } from '@/components/admin/AnnouncementForm';
import { AutoRefresh } from '@/components/admin/AutoRefresh';
import { ago } from '@/components/admin/format';
import { PanelSkeleton } from '@/components/Skeletons';
import { requireAdmin } from '@/server/auth';
import { telegramMode } from '@/server/botSettings';
import * as repo from '@/server/repo';

export const metadata: Metadata = { title: 'Announcements' };

export default function AdminAnnouncementsPage() {
  return (
    <>
      <div className="page-head">
        <div>
          <p className="eyebrow">Admin</p>
          <h1>Announcements</h1>
          <p className="page-head-desc">Send a message through the Telegram bot to everyone, to channel owners, or to one person.</p>
        </div>
      </div>
      <Suspense fallback={<PanelSkeleton rows={2} />}>
        <Announcements />
      </Suspense>
    </>
  );
}

const AUDIENCE: Record<repo.AnnouncementAudience, string> = { all: 'Everyone', owners: 'Channel owners', one: 'One person' };

async function Announcements() {
  await requireAdmin();
  const counts = { all: repo.countAudience('all'), owners: repo.countAudience('owners') };
  const history = repo.listAnnouncements(30);
  const people = new Map(history.flatMap((a) => (a.targetUserId ? [[a.targetUserId, repo.getUser(a.targetUserId)] as const] : [])));
  return (
    <>
      {telegramMode() !== 'live' ? (
        <p className="panel small muted">No bot is connected, so announcements go to each person’s dev outbox (shown in their Settings) instead of Telegram.</p>
      ) : null}
      <section className="panel" aria-labelledby="ann-new-h">
        <h2 id="ann-new-h" className="panel-title">
          New announcement
        </h2>
        <AnnouncementForm counts={counts} />
      </section>

      <section className="panel" aria-labelledby="ann-hist-h">
        <h2 id="ann-hist-h" className="panel-title">
          Sent
        </h2>
        <AutoRefresh active={history.some((a) => a.status === 'sending')} />
        {history.length === 0 ? (
          <p className="small muted">Nothing sent yet.</p>
        ) : (
          <ul className="ann-history">
            {history.map((a) => {
              const done = a.sent + a.failed + a.blocked;
              const to = a.audience === 'one' ? (people.get(a.targetUserId!) ? `@${people.get(a.targetUserId!)!.handle}` : 'one person') : AUDIENCE[a.audience];
              return (
                <li key={a.id}>
                  <p className="ann-history-text">{a.text}</p>
                  <p className="small muted">
                    {to} · by {a.adminName} · <span suppressHydrationWarning>{ago(a.createdAt)}</span>
                  </p>
                  <p className="small ann-history-stats">
                    {a.status === 'sending' ? (
                      <span className="chip chip-accent">
                        Sending {done.toLocaleString('en-US')} / {a.total.toLocaleString('en-US')}
                      </span>
                    ) : a.status === 'failed' ? (
                      <span className="chip">Stopped</span>
                    ) : (
                      <span className="chip">Done</span>
                    )}
                    <span>{a.sent.toLocaleString('en-US')} delivered</span>
                    {a.blocked ? <span>{a.blocked.toLocaleString('en-US')} blocked the bot</span> : null}
                    {a.failed ? <span className="err">{a.failed.toLocaleString('en-US')} failed</span> : null}
                  </p>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </>
  );
}
