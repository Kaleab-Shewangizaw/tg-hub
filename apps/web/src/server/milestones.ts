import 'server-only';
import { localDate, type DayMilestone } from '@emberly/core';

/**
 * Grid milestones by local date (in the owner's time zone): the day they
 * joined Tally, and for each of their channels the day it was connected to
 * Tally and the day it was created on Telegram (once a history fetch or
 * import has seen that).
 */
export function buildMilestones(input: {
  timeZone: string;
  joinedAt?: string | null;
  channels: { id: string; connectedAt: string; telegramCreatedAt: string | null }[];
}): Record<string, DayMilestone[]> {
  const out: Record<string, DayMilestone[]> = {};
  const add = (iso: string | null | undefined, m: DayMilestone) => {
    if (!iso) return;
    (out[localDate(new Date(iso), input.timeZone)] ??= []).push(m);
  };
  for (const c of input.channels) add(c.telegramCreatedAt, { kind: 'created', channelId: c.id });
  add(input.joinedAt, { kind: 'joined', channelId: null });
  for (const c of input.channels) add(c.connectedAt, { kind: 'connected', channelId: c.id });
  return out;
}
