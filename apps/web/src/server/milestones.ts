import 'server-only';
import { localDate, type DayMilestone } from '@emberly/core';

/**
 * Grid milestones by local date (in the owner's time zone): the day they
 * joined Tally, and for each of their channels the day it was connected to
 * Tally, the day it was created on Telegram (once a history fetch or import
 * has seen that), the days it went live, and the days it got a new photo or
 * name or lost its photo (a rename says what it was called before, when
 * Tally saw that too).
 */
export function buildMilestones(input: {
  timeZone: string;
  joinedAt?: string | null;
  channels: { id: string; connectedAt: string; telegramCreatedAt: string | null }[];
  /** Live streams in those channels. */
  liveStreams?: { channelId: string; startedAt: string; durationSec: number | null }[];
  /** New photos and names in those channels. */
  changes?: { channelId: string; kind: 'photo' | 'photo_removed' | 'renamed'; at: string; messageId?: string; title: string | null }[];
}): Record<string, DayMilestone[]> {
  const out: Record<string, DayMilestone[]> = {};
  const add = (iso: string | null | undefined, m: DayMilestone) => {
    if (!iso) return;
    (out[localDate(new Date(iso), input.timeZone)] ??= []).push(m);
  };
  for (const c of input.channels) add(c.telegramCreatedAt, { kind: 'created', channelId: c.id });
  add(input.joinedAt, { kind: 'joined', channelId: null });
  for (const c of input.channels) add(c.connectedAt, { kind: 'connected', channelId: c.id });
  for (const l of input.liveStreams ?? []) add(l.startedAt, { kind: 'live', channelId: l.channelId, durationSec: l.durationSec });
  const names = new Map<string, string>();
  for (const c of [...(input.changes ?? [])].sort((a, b) => a.at.localeCompare(b.at))) {
    if (c.kind === 'photo') {
      add(c.at, { kind: 'photo', channelId: c.channelId, messageId: c.messageId ?? null });
      continue;
    }
    if (c.kind === 'photo_removed') {
      add(c.at, { kind: 'photo', channelId: c.channelId, removed: true });
      continue;
    }
    add(c.at, { kind: 'renamed', channelId: c.channelId, title: c.title, from: names.get(c.channelId) ?? null });
    if (c.title) names.set(c.channelId, c.title);
  }
  return out;
}
