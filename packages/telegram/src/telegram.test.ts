import { describe, expect, it } from 'vitest';
import { createTelegramProvider, parseTelegramExport, parseUpdate, type TgUpdate } from './index';

const chat = { id: -1001234567890, type: 'channel' as const, title: 'Field Notes', username: 'fieldnotes' };

describe('parseUpdate', () => {
  it('normalizes a channel post', () => {
    const [e] = parseUpdate({ update_id: 1, channel_post: { message_id: 42, date: 1772625600, chat, caption: 'Hello   world', photo: [{}] } });
    expect(e).toEqual({
      type: 'post_published',
      channel: { externalId: '-1001234567890', title: 'Field Notes', handle: 'fieldnotes' },
      post: {
        externalId: '42',
        publishedAt: '2026-03-04T12:00:00.000Z',
        editedAt: null,
        kind: 'photo',
        textPreview: 'Hello world',
        url: 'https://t.me/fieldnotes/42',
        forwardedFrom: null,
      },
    });
  });

  it('records where a forwarded post came from', () => {
    const source = { id: -1009876543210, type: 'channel' as const, title: 'Morning Pages', username: 'morningpages' };
    const fromChannel = parseUpdate({ update_id: 5, channel_post: { message_id: 43, date: 1772625600, chat, text: 'Worth reading', forward_origin: { type: 'channel', date: 1772620000, chat: source, message_id: 77 } } });
    expect(fromChannel[0]).toMatchObject({ post: { forwardedFrom: { kind: 'channel', title: 'Morning Pages', username: 'morningpages', externalId: '-1009876543210', messageId: '77' } } });
    const fromHidden = parseUpdate({ update_id: 6, channel_post: { message_id: 44, date: 1772625600, chat, text: 'hi', forward_origin: { type: 'hidden_user', date: 1772620000, sender_user_name: 'Ada' } } });
    expect(fromHidden[0]).toMatchObject({ post: { forwardedFrom: { kind: 'hidden', title: 'Ada', username: null, externalId: null } } });
  });

  it('reads forwards from exports and MTProto history', () => {
    const r = parseTelegramExport({
      name: 'Field Notes',
      type: 'public_channel',
      id: 1234567890,
      messages: [
        { id: 1, type: 'message', date_unixtime: '1772625600', text: 'mine' },
        { id: 2, type: 'message', date_unixtime: '1772625700', text: 'theirs', forwarded_from: 'Morning Pages', forwarded_from_id: 'channel9876543210', forwarded_from_username: 'morningpages', forwarded_message_id: 77 },
        { id: 3, type: 'message', date_unixtime: '1772625800', text: 'a person', forwarded_from: 'Ada', forwarded_from_id: 'user42' },
        { id: 4, type: 'message', date_unixtime: '1772625900', text: 'name only', forwarded_from: 'Someone Hidden' },
      ],
    });
    expect(r.posts.map((p) => p.forwardedFrom)).toEqual([
      null,
      { kind: 'channel', title: 'Morning Pages', username: 'morningpages', externalId: '-1009876543210', messageId: '77' },
      { kind: 'user', title: 'Ada', username: null, externalId: null, messageId: null },
      { kind: 'hidden', title: 'Someone Hidden', username: null, externalId: null, messageId: null },
    ]);
  });

  it('sums anonymous reaction counts and keeps the breakdown', () => {
    const [e] = parseUpdate({
      update_id: 2,
      message_reaction_count: {
        chat,
        message_id: 42,
        date: 1772625600,
        reactions: [
          { type: { type: 'emoji', emoji: '🔥' }, total_count: 5 },
          { type: { type: 'custom_emoji', custom_emoji_id: 'a' }, total_count: 2 },
          { type: { type: 'custom_emoji', custom_emoji_id: 'b' }, total_count: 1 },
          { type: { type: 'paid' }, total_count: 3 },
        ],
      },
    });
    expect(e).toMatchObject({ type: 'metrics_updated', postExternalId: '42', metrics: { reactions: { value: 11 } } });
    if (e?.type === 'metrics_updated') {
      expect(e.metrics.reactions!.breakdown).toEqual([
        { label: '🔥', count: 5 },
        { label: 'Custom emoji', count: 3 },
        { label: '⭐ Paid', count: 3 },
      ]);
    }
  });

  it('maps bot membership changes to connection status', () => {
    const base = { chat, from: { id: 7, is_bot: false, first_name: 'A' }, date: 1, old_chat_member: { status: 'left' as const, user: { id: 1, is_bot: true, first_name: 'b' } } };
    const added = parseUpdate({ update_id: 3, my_chat_member: { ...base, new_chat_member: { status: 'administrator', user: base.old_chat_member.user } } });
    const removed = parseUpdate({ update_id: 4, my_chat_member: { ...base, new_chat_member: { status: 'kicked', user: base.old_chat_member.user } } });
    expect(added[0]).toMatchObject({ status: 'active', actorExternalUserId: '7' });
    expect(removed[0]).toMatchObject({ status: 'disconnected' });
  });

  it('reads /start deep-link tokens from private chats only', () => {
    const update = (type: 'private' | 'group'): TgUpdate => ({
      update_id: 5,
      message: { message_id: 1, date: 1, chat: { id: 7, type }, from: { id: 7, is_bot: false, first_name: 'Ada' }, text: '/start abc_DEF-123' },
    });
    expect(parseUpdate(update('private'))).toEqual([{ type: 'account_link_requested', externalUserId: '7', displayName: 'Ada', username: null, linkToken: 'abc_DEF-123' }]);
    expect(parseUpdate(update('group'))).toEqual([]);
  });

  it('ignores updates from groups', () => {
    expect(parseUpdate({ update_id: 6, channel_post: { message_id: 1, date: 1, chat: { id: 1, type: 'supergroup' }, text: 'x' } })).toEqual([]);
  });
});

describe('parseTelegramExport', () => {
  it('reads the format written by scripts/telegram-history.py', () => {
    const result = parseTelegramExport({
      name: 'Durov',
      type: 'public_channel',
      id: 1006503122,
      messages: [
        { id: 1, type: 'message', date: '2024-01-02T10:00:00', date_unixtime: '1704189600', text: 'Hello', reactions: [{ type: 'emoji', emoji: '👍', count: 5 }, { type: 'custom_emoji', count: 2 }, { type: 'paid', count: 1 }] },
        { id: 2, type: 'message', date: '2024-01-03T10:00:00', date_unixtime: '1704276000', text: '', photo: '(photo)' },
        { id: 3, type: 'message', date: '2024-01-04T10:00:00', date_unixtime: '1704362400', text: 'Vote', poll: { question: 'Which?' } },
      ],
    });
    expect(result.channel.externalId).toBe('-1001006503122');
    expect(result.posts.map((p) => p.kind)).toEqual(['text', 'photo', 'poll']);
    expect(result.posts[0]?.metrics?.reactions?.value).toBe(8);
    expect(result.posts[1]!.metrics).toEqual({});
  });

  it('imports messages, skips service entries, keeps reactions only when present', () => {
    const result = parseTelegramExport({
      name: 'Field Notes',
      type: 'public_channel',
      id: 1234567890,
      messages: [
        { id: 1, type: 'service', date_unixtime: '1772625600', action: 'create_channel' },
        { id: 2, type: 'message', date_unixtime: '1772625600', text: ['Hello ', { type: 'bold', text: 'there' }], reactions: [{ type: 'emoji', count: 4, emoji: '❤️' }] },
        { id: 3, type: 'message', date_unixtime: '1772712000', photo: 'photos/a.jpg', text: '' },
      ],
    });
    expect(result.channel.externalId).toBe('-1001234567890');
    expect(result.skipped).toBe(1);
    expect(result.posts).toHaveLength(2);
    expect(result.posts[0]).toMatchObject({ textPreview: 'Hello there', kind: 'text', metrics: { reactions: { value: 4 } } });
    expect(result.posts[1]).toMatchObject({ kind: 'photo', metrics: {} });
  });

  it('groups album items: by Telegram’s id when present, else media of one kind sent in the same second', () => {
    const t = '1772625600';
    const desktop = parseTelegramExport({
      type: 'public_channel',
      id: 1,
      messages: [
        { id: 1, type: 'message', date_unixtime: t, photo: 'a.jpg', text: 'trip' },
        { id: 2, type: 'message', date_unixtime: t, media_type: 'video_file', file: 'b.mp4', text: '' },
        { id: 3, type: 'message', date_unixtime: t, file: 'c.pdf', text: '' }, // a file can't join a photo album
        { id: 4, type: 'message', date_unixtime: t, file: 'd.pdf', text: '' },
        { id: 5, type: 'message', date_unixtime: t, text: 'just text' },
        { id: 6, type: 'message', date_unixtime: '1772625700', photo: 'e.jpg', text: '' },
      ],
    });
    expect(desktop.posts.map((p) => p.groupId ?? null)).toEqual(['export:1', 'export:1', 'export:3', 'export:3', null, null]);

    const mtproto = parseTelegramExport({
      type: 'private_channel',
      id: 1,
      messages: [
        { id: 7, type: 'message', date_unixtime: t, photo: '(photo)', text: '', grouped_id: '555' },
        { id: 8, type: 'message', date_unixtime: t, photo: '(photo)', text: '' }, // same second, but Telegram says it's not in the album
      ],
    });
    expect(mtproto.posts.map((p) => p.groupId ?? null)).toEqual(['555', null]);
  });

  it('reads album ids from bot updates', () => {
    const chat = { id: -100, type: 'channel' as const, title: 'C' };
    const [e] = parseUpdate({ update_id: 1, channel_post: { message_id: 3, date: 1, chat, photo: [{}], media_group_id: 'm1' } });
    expect(e).toMatchObject({ type: 'post_published', post: { groupId: 'm1', kind: 'photo' } });
  });

  it('reads when the channel was created from its service message', () => {
    const r = parseTelegramExport({
      type: 'public_channel',
      id: 1,
      messages: [
        { id: 1, type: 'service', date_unixtime: '1700000000', action: 'create_channel', text: '' },
        { id: 2, type: 'message', date_unixtime: '1700000100', text: 'hello' },
      ],
    });
    expect(r.createdAt).toBe(new Date(1_700_000_000_000).toISOString());
    expect(r.posts).toHaveLength(1);
    expect(parseTelegramExport({ type: 'public_channel', id: 1, messages: [] }).createdAt).toBeNull();
  });

  it('reads live streams from an export, and never counts them as posts', () => {
    const r = parseTelegramExport({
      type: 'public_channel',
      id: 1,
      messages: [
        { id: 5, type: 'service', date_unixtime: '1700000000', action: 'group_call', text: '' },
        { id: 6, type: 'service', date_unixtime: '1700002700', action: 'group_call', duration: 2700, text: '' },
      ],
    });
    expect(r.posts).toHaveLength(0);
    expect(r.liveStreams).toEqual([
      { messageId: '5', at: new Date(1_700_000_000_000).toISOString(), phase: 'started', durationSec: null },
      { messageId: '6', at: new Date(1_700_002_700_000).toISOString(), phase: 'ended', durationSec: 2700 },
    ]);
  });

  it('reads new and removed photos and new names from an export', () => {
    const r = parseTelegramExport({
      type: 'public_channel',
      id: 1,
      messages: [
        { id: 7, type: 'service', date_unixtime: '1700000000', action: 'edit_group_photo', text: '' },
        { id: 8, type: 'service', date_unixtime: '1700000100', action: 'edit_group_title', title: 'Field Notes', text: '' },
        { id: 9, type: 'service', date_unixtime: '1700000200', action: 'delete_group_photo', text: '' },
      ],
    });
    expect(r.posts).toHaveLength(0);
    expect(r.changes).toEqual([
      { messageId: '7', at: new Date(1_700_000_000_000).toISOString(), kind: 'photo', title: null },
      { messageId: '8', at: new Date(1_700_000_100_000).toISOString(), kind: 'renamed', title: 'Field Notes' },
      { messageId: '9', at: new Date(1_700_000_200_000).toISOString(), kind: 'photo_removed', title: null },
    ]);
  });

  it('turns live stream messages into stream events, and other service messages into nothing', () => {
    const chat = { id: -100, type: 'channel' as const, title: 'C' };
    const [started] = parseUpdate({ update_id: 1, channel_post: { message_id: 7, date: 1000, chat, video_chat_started: {} } });
    expect(started).toMatchObject({ type: 'live_stream', phase: 'started', messageId: '7' });
    const [ended] = parseUpdate({ update_id: 2, channel_post: { message_id: 8, date: 4600, chat, video_chat_ended: { duration: 3600 } } });
    expect(ended).toMatchObject({ type: 'live_stream', phase: 'ended', durationSec: 3600 });
    expect(parseUpdate({ update_id: 3, channel_post: { message_id: 9, date: 5000, chat, pinned_message: { message_id: 2 } } })).toEqual([]);
  });

  it('turns a new channel name into a change event, not a post', () => {
    const chat = { id: -100, type: 'channel' as const, title: 'D' };
    expect(parseUpdate({ update_id: 4, channel_post: { message_id: 10, date: 5000, chat, new_chat_title: 'D' } })).toEqual([
      { type: 'channel_changed', channel: { externalId: '-100', title: 'D', handle: null }, messageId: '10', at: new Date(5_000_000).toISOString(), change: 'title', title: 'D' },
    ]);
  });

  it('turns a new or removed channel photo into a photo-changed event and an activity, not a post', () => {
    const chat = { id: -100, type: 'channel' as const, title: 'C' };
    expect(parseUpdate({ update_id: 5, channel_post: { message_id: 11, date: 5000, chat, new_chat_photo: [{}] } })).toEqual([
      { type: 'channel_changed', channel: { externalId: '-100', title: 'C', handle: null }, messageId: '11', at: new Date(5_000_000).toISOString(), change: 'photo', title: null },
      { type: 'channel_photo_changed', channel: { externalId: '-100', title: 'C', handle: null } },
    ]);
    expect(parseUpdate({ update_id: 6, channel_post: { message_id: 12, date: 5000, chat, delete_chat_photo: true } })).toEqual([
      { type: 'channel_changed', channel: { externalId: '-100', title: 'C', handle: null }, messageId: '12', at: new Date(5_000_000).toISOString(), change: 'photo_removed', title: null },
      { type: 'channel_photo_changed', channel: { externalId: '-100', title: 'C', handle: null } },
    ]);
  });

  it('rejects non-channel exports', () => {
    expect(() => parseTelegramExport({ type: 'personal_chat', id: 1, messages: [] })).toThrow(/not a channel/);
  });
});

describe('provider.verifyChannel', () => {
  it('checks bot admin status and owner management rights', async () => {
    const calls: string[] = [];
    const provider = createTelegramProvider({
      token: 'x',
      client: {
        async call<T>(method: string, params: Record<string, unknown> = {}) {
          calls.push(method);
          const results: Record<string, unknown> = {
            getChat: { ...chat },
            getMe: { id: 99, is_bot: true, first_name: 'Tally', username: 'tally_bot' },
            getChatMemberCount: 1240,
          };
          if (method === 'getChatMember') {
            return { status: params.user_id === 99 ? 'administrator' : 'creator', user: { id: params.user_id } } as T;
          }
          return results[method] as T;
        },
      },
    });
    const v = await provider.verifyChannel({ channelRef: '@fieldnotes', ownerExternalUserId: '7' });
    expect(v.ok).toBe(true);
    expect(v.status).toBe('active');
    expect(v.channel).toMatchObject({ externalId: '-1001234567890', memberCount: 1240 });
    expect(v.checks.every((c) => c.passed)).toBe(true);
  });
});
