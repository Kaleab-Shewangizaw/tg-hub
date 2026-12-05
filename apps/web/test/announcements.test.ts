import { mkdtempSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { announcementHtml, validButtonUrl } from '@/components/announceFormat';

process.env.DATA_DIR = mkdtempSync(path.join(os.tmpdir(), 'tally-announce-'));
delete process.env.TELEGRAM_BOT_TOKEN;

describe('announcement text', () => {
  it('keeps **bold**, _italic_ and [links](https://…), and escapes everything else', () => {
    expect(announcementHtml('**New:** _streaks_ are here. [Read more](https://tally.example/blog?a=1&b=2)')).toBe(
      '<b>New:</b> <i>streaks</i> are here. <a href="https://tally.example/blog?a=1&amp;b=2">Read more</a>',
    );
    expect(announcementHtml('<script>alert(1)</script> & co')).toBe('&lt;script&gt;alert(1)&lt;/script&gt; &amp; co');
    // Only http(s) links become links; snake_case words stay as they are.
    expect(announcementHtml('[x](javascript:alert(1)) my_file_name')).toBe('[x](javascript:alert(1)) my_file_name');
    expect(announcementHtml('[x](https://a.example/"onmouseover=1)')).toBe('<a href="https://a.example/&quot;onmouseover=1">x</a>');
    expect(validButtonUrl('https://tally.example')).toBe(true);
    expect(validButtonUrl('javascript:alert(1)')).toBe(false);
  });
});

describe('sending announcements', () => {
  it('goes to linked people who kept them on, owners only when asked, and picks up where it stopped', async () => {
    const repo = await import('@/server/repo');
    const { getDb } = await import('@/server/db');
    const { announcementMessage, runAnnouncement } = await import('@/server/announcements');
    let n = 0;
    const person = (o: { linked?: boolean; off?: boolean; suspended?: boolean; owner?: boolean } = {}) => {
      const u = repo.createUser({ email: `ann${++n}@example.com`, name: `P${n}`, passwordHash: 'x', settings: repo.defaultSettings('UTC') })!;
      if (o.linked !== false) getDb().prepare('UPDATE users SET telegram_user_id = ? WHERE id = ?').run(String(5000 + n), u.id);
      if (o.off) repo.setNotifyAnnouncements(u.id, false);
      if (o.suspended) getDb().prepare('UPDATE users SET suspended_at = ? WHERE id = ?').run(new Date().toISOString(), u.id);
      if (o.owner) repo.upsertChannel({ platform: 'telegram', externalId: `-10077${n}`, title: `C${n}`, handle: null, status: 'active', statusDetail: null, source: 'live', userId: u.id });
      return u;
    };
    const a = person({ owner: true });
    const b = person();
    const c = person({ owner: true });
    person({ linked: false });
    person({ off: true, owner: true });
    person({ suspended: true });
    expect(repo.countAudience('all')).toBe(3);
    expect(repo.countAudience('owners')).toBe(2);
    expect(repo.countAudience('one', b.id)).toBe(1);

    // No bot here: each message lands in the person's dev outbox.
    const sent = repo.createAnnouncement({ adminId: a.id, adminName: 'Admin', text: '**Hello** there', buttonText: 'Open', buttonUrl: 'https://tally.example', audience: 'all', targetUserId: null, total: 3 });
    await runAnnouncement(sent.id, 0);
    expect(repo.getAnnouncement(sent.id)).toMatchObject({ status: 'done', sent: 3, failed: 0, blocked: 0 });
    for (const u of [a, b, c]) expect(repo.listDevOutbox(u.id)[0]?.text).toContain('Hello there');

    // A send cut short after the first owner carries on with the rest only.
    const owners = repo.audienceAfter('owners', null, null, 10);
    const half = repo.createAnnouncement({ adminId: a.id, adminName: 'Admin', text: 'Second', buttonText: null, buttonUrl: null, audience: 'owners', targetUserId: null, total: 2 });
    repo.advanceAnnouncement(half.id, { sent: 1, failed: 0, blocked: 0, cursor: owners[0]!.id });
    await runAnnouncement(half.id, 0);
    expect(repo.getAnnouncement(half.id)).toMatchObject({ status: 'done', sent: 2 });
    expect(repo.listDevOutbox(owners[1]!.id)[0]?.text).toContain('Second');
    expect(repo.listDevOutbox(owners[0]!.id).filter((m) => m.text.startsWith('Second'))).toHaveLength(0);

    // Telegram refuses buttons to local addresses: the link goes in the text instead.
    expect(announcementMessage({ text: 'Hi', buttonText: 'Open', buttonUrl: 'https://tally.example/x' }).buttons).toEqual([[{ text: 'Open', url: 'https://tally.example/x' }]]);
    const local = announcementMessage({ text: 'Hi', buttonText: 'Open', buttonUrl: 'http://localhost:3000/x' });
    expect(local.buttons).toEqual([]);
    expect(local.text).toContain('<a href="http://localhost:3000/x">Open</a>');
    expect(local.text).toContain('Turn these off in Settings');
  });
});
