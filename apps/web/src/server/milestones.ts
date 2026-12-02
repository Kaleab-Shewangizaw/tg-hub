import 'server-only';
import { localDate, type DayMilestone } from '@emberly/core';

/**
 * Grid milestones by local date (in the owner's time zone): the day they
 * joined Tally, and for each of their channels the day it was connected to
 * Tally, the day it was created on Telegram (once a history fetch or import
 * has seen that), and the days it went live.
 */
export function buildMilestones(input: {
  timeZone: string;
  joinedAt?: string | null;
  channels: { id: string; connectedAt: string; telegramCreatedAt: string | null }[];
  /** Live streams in those channels. */
  liveStreams?: { channelId: string; startedAt: string; durationSec: number | null }[];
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
  return out;
}
