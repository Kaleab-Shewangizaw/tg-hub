import { mkdtempSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';

process.env.DATA_DIR = mkdtempSync(path.join(os.tmpdir(), 'tally-description-'));

// Telegram, as the bot sees a public channel it isn't in.
let description = '';
let botStatus = 'left';
vi.mock('@/server/platforms', () => ({
  telegramProvider: () => ({
    getMe: async () => ({ id: 9, is_bot: true, first_name: 'Tally', username: 'tally_test_bot' }),
    client: {
      call: async (method: string, body: { chat_id: string | number }) => {
        if (method === 'getChat') {
          if (body.chat_id !== '@fieldnotes') {
            const { TelegramApiError } = await import('@emberly/telegram');
            throw new TelegramApiError('getChat', 400, 'Bad Request: chat not found', null);
          }
          return { id: -1001, type: 'channel', title: 'Field Notes', username: 'fieldnotes', description };
        }
        if (method === 'getChatMemberCount') return 1200;
        if (method === 'getChatMember') return { user: { id: 9, is_bot: true, first_name: 'Tally' }, status: botStatus };
        return {};
      },
    },
  }),
}));
vi.mock('@/server/botSettings', async (orig) => ({ ...(await orig<typeof import('@/server/botSettings')>()), telegramMode: () => 'live' }));
vi.mock('@/server/history', () => ({ historyAvailability: () => ({ ok: true }), historyStatus: () => ({ state: 'done' }), startHistoryFetch: () => {} }));
vi.mock('@/server/reader', () => ({ readerAccount: () => ({ name: 'Reader', username: null, phoneHint: '12', signedInAt: '2026-12-01T00:00:00Z' }) }));
vi.mock('@/server/channelPhotos', () => ({ refreshChannelPhoto: async () => null }));

describe('connecting a channel with a code in its description', () => {
  it('reads @username, t.me links and post links', async () => {
    const { channelUsername } = await import('@/server/descriptionClaim');
    expect(channelUsername('@fieldnotes')).toBe('fieldnotes');
    expect(channelUsername('fieldnotes')).toBe('fieldnotes');
    expect(channelUsername('https://t.me/fieldnotes/42')).toBe('fieldnotes');
    expect(channelUsername('t.me/FieldNotes')).toBe('FieldNotes');
    expect(channelUsername('https://t.me/+abcInvite')).toBeNull();
    expect(channelUsername('ab')).toBeNull();
  });

  it('gives each account its own code, and connects only when that code is in the description', async () => {
    const repo = await import('@/server/repo');
    const { startDescriptionClaim, checkDescriptionClaim, descriptionCode } = await import('@/server/descriptionClaim');
    const make = (email: string, name: string) => repo.createUser({ email, name, passwordHash: 'x', settings: repo.defaultSettings('UTC') })!;
    const owner = make('owner@example.com', 'Owner');
    const other = make('other@example.com', 'Other');

    const start = await startDescriptionClaim(owner, 't.me/fieldnotes');
    expect(start).toMatchObject({ ok: true, state: 'code', title: 'Field Notes', handle: 'fieldnotes' });
    const code = (start as { code: string }).code;
    expect(code).toMatch(/^tally-[0-9a-f]{10}$/);
    expect(code).toBe(descriptionCode(owner.id, '-1001')); // the same every time
    expect(descriptionCode(other.id, '-1001')).not.toBe(code); // and different per account

    // Not saved yet: nothing connected, and the code is shown again.
    description = 'Notes from the field.';
    const early = await checkDescriptionClaim(owner, '@fieldnotes');
    expect(early).toMatchObject({ ok: false, code });
    expect(repo.findChannel('telegram', '-1001')).toBeNull();

    // Someone else's code doesn't count for this account.
    description = `Notes from the field. ${descriptionCode(other.id, '-1001')}`;
    expect((await checkDescriptionClaim(owner, '@fieldnotes')).ok).toBe(false);

    description = `Notes from the field. ${code}`;
    expect(await checkDescriptionClaim(owner, '@fieldnotes')).toMatchObject({ ok: true, state: 'connected' });
    const channel = repo.findChannel('telegram', '-1001')!;
    expect(channel).toMatchObject({ userId: owner.id, status: 'active', source: 'live', handle: 'fieldnotes', memberCount: 1200, trackedBy: 'description' });
    expect(repo.listDescriptionTrackedChannels().map((c) => c.id)).toEqual([channel.id]);

    // Now it's someone's: another account can't take it with its own code.
    description = descriptionCode(other.id, '-1001');
    const taken = await checkDescriptionClaim(other, '@fieldnotes');
    expect(taken.ok).toBe(false);
    expect(repo.findChannel('telegram', '-1001')!.userId).toBe(owner.id);
    expect((await startDescriptionClaim(other, '@fieldnotes')).ok).toBe(false);

    // Unknown channel.
    expect(await checkDescriptionClaim(owner, '@nosuchchannel')).toMatchObject({ ok: false });
  });

  it('switches to the bot when the bot is already an admin there, and back to the bot when it is added later', async () => {
    const repo = await import('@/server/repo');
    const { checkDescriptionClaim, descriptionCode } = await import('@/server/descriptionClaim');
    const { applyInboundEvents } = await import('@/server/ingest');
    const user = repo.createUser({ email: 'admin@example.com', name: 'Admin', passwordHash: 'x', settings: repo.defaultSettings('UTC') })!;
    const id = repo.findChannel('telegram', '-1001')!.id;
    repo.deleteChannel(id);

    botStatus = 'administrator';
    description = descriptionCode(user.id, '-1001');
    expect((await checkDescriptionClaim(user, '@fieldnotes')).ok).toBe(true);
    expect(repo.findChannel('telegram', '-1001')!.trackedBy).toBe('bot');

    // Polled again, then the bot is added: Telegram pushes posts from now on.
    repo.setChannelTrackedBy(repo.findChannel('telegram', '-1001')!.id, 'description');
    applyInboundEvents(
      'telegram',
      [{ type: 'channel_access_changed', channel: { externalId: '-1001', title: 'Field Notes', handle: 'fieldnotes' }, status: 'active', detail: null, actorExternalUserId: null, at: '2026-12-05T10:00:00Z' } as never],
      'live',
    );
    expect(repo.findChannel('telegram', '-1001')).toMatchObject({ userId: user.id, trackedBy: 'bot' });
  });
});

describe('reading new posts of a channel the bot is not in', () => {
  it('asks for the ids after the last one seen, 100 at a time, until they stop existing', async () => {
    const { Api, helpers } = await import('telegram');
    const { messagesAfter } = await vi.importActual<typeof import('@/server/history')>('@/server/history');
    const peer = new Api.PeerChannel({ channelId: helpers.returnBigInt(1) });
    // Messages 1000..1249, with 1100 deleted.
    const all = new Map(
      Array.from({ length: 250 }, (_, i) => 1000 + i)
        .filter((id) => id !== 1100)
        .map((id) => [id, new Api.Message({ id, peerId: peer, date: 1_700_000_000 + id, message: `post ${id}`, post: true })]),
    );
    const asked: number[][] = [];
    // Like channels.getMessages: one answer per id, empty where there's no message.
    const getBatch = async (ids: number[]) => {
      asked.push(ids);
      return { messages: ids.map((id) => all.get(id) ?? new Api.MessageEmpty({ id })), peers: new Map() };
    };

    const few = await messagesAfter(getBatch, 1245);
    expect(few.messages.map((m) => m.id)).toEqual([1246, 1247, 1248, 1249]);
    expect(asked).toHaveLength(1);
    expect(asked[0]![0]).toBe(1246);

    const many = await messagesAfter(getBatch, 1009);
    expect(many.messages).toHaveLength(239); // 1010..1249 without the deleted one
    expect(many.messages[0]!.id).toBe(1010);
    expect(many.messages.at(-1)!.id).toBe(1249);

    expect((await messagesAfter(getBatch, 1249)).messages).toEqual([]);
  });
});
