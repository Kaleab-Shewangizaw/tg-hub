import 'server-only';
import type { DataSource, InboundEvent, PlatformId } from '@emberly/core';
import { sha256 } from './auth';
import { linkedMessage, linkExpiredMessage, linkRefusedMessage, type BotMessage } from './botCommands';
import { transaction } from './db';
import * as repo from './repo';

/**
 * Platform-neutral ingestion: applies normalized events from any provider.
 * Telegram webhooks, the development simulator and (later) X polling all
 * end up here.
 */

export interface IngestResult {
  postsAdded: number;
  postsUpdated: number;
  metricsApplied: number;
  /** Direct messages to send back on the platform (e.g. "account linked"). */
  replies: { externalUserId: string; message: BotMessage }[];
  linkedUserIds: string[];
}

export function applyInboundEvents(platform: PlatformId, events: InboundEvent[], source: DataSource): IngestResult {
  const result: IngestResult = { postsAdded: 0, postsUpdated: 0, metricsApplied: 0, replies: [], linkedUserIds: [] };

  transaction(() => {
    for (const e of events) {
      switch (e.type) {
        case 'live_stream': {
          const channel = repo.findChannel(platform, e.channel.externalId);
          if (channel) repo.recordLiveStream(channel.id, e);
          break;
        }
        case 'channel_changed': {
          const channel = repo.findChannel(platform, e.channel.externalId);
          if (!channel) break;
          repo.recordChannelChange(channel.id, { messageId: e.messageId, at: e.at, kind: e.change === 'title' ? 'renamed' : e.change, title: e.title });
          if (e.title) repo.setChannelTitle(channel.id, e.title);
          break;
        }
        case 'post_published':
        case 'post_edited': {
          let channel = repo.findChannel(platform, e.channel.externalId);
          if (!channel || channel.status === 'disconnected' || channel.status === 'pending') {
            // Receiving a post proves the integration can see the channel.
            channel = repo.upsertChannel({ platform, ...e.channel, status: 'active', statusDetail: null, source });
          } else {
            repo.touchChannel(channel.id, new Date().toISOString());
          }
          const parked = repo.takeParkedMetrics(platform, e.channel.externalId, e.post.externalId);
          const isNew = repo.upsertPost(channel.id, { ...e.post, metrics: { ...e.post.metrics, ...parked } }, source);
          if (isNew) result.postsAdded += 1;
          else result.postsUpdated += 1;
          break;
        }

        case 'metrics_updated': {
          const channel = repo.findChannel(platform, e.channelExternalId);
          if (channel && repo.mergePostMetrics(channel.id, e.postExternalId, e.metrics)) result.metricsApplied += 1;
          else repo.parkMetrics(platform, e.channelExternalId, e.postExternalId, e.metrics);
          break;
        }

        case 'channel_access_changed': {
          const actor = e.actorExternalUserId ? repo.getUserByTelegramId(e.actorExternalUserId) : null;
          const saved = repo.upsertChannel({
            platform,
            ...e.channel,
            status: e.status,
            statusDetail: e.detail,
            source,
            // Only the admin who adds the bot can auto-claim an unowned channel.
            userId: e.status === 'active' && actor ? actor.id : null,
            addedByExternalUser: e.status === 'active' ? e.actorExternalUserId : null,
          });
          // The bot is an admin now: Telegram pushes new posts, so nothing needs to poll for them.
          if (e.status === 'active') repo.setChannelTrackedBy(saved.id, 'bot');
          break;
        }

        case 'account_link_requested': {
          const userId = repo.consumeLinkToken(sha256(e.linkToken), platform);
          if (!userId) {
            result.replies.push({ externalUserId: e.externalUserId, message: linkExpiredMessage() });
            break;
          }
          const link = repo.linkTelegramAccount(userId, { id: e.externalUserId, name: e.displayName, username: e.username });
          if (link !== 'linked') {
            result.replies.push({ externalUserId: e.externalUserId, message: linkRefusedMessage(link) });
            break;
          }
          const claimed = repo.claimChannelsAddedBy(platform, e.externalUserId, userId);
          result.linkedUserIds.push(userId);
          result.replies.push({ externalUserId: e.externalUserId, message: linkedMessage(claimed) });
          break;
        }
      }
    }
  });

  return result;
}
