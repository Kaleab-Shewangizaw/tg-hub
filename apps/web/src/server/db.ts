import 'server-only';
import { chmodSync, existsSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { config } from './config';
import { uniqueHandle } from './handles';
import { TALLY_HANDLE, TALLY_USER_ID } from './system';

/**
 * SQLite via Node's built-in `node:sqlite`: no extra service to run for the
 * MVP. All access goes through `repo.ts`, so moving to Postgres later means
 * re-implementing that one module.
 *
 * Timestamps are stored as ISO-8601 UTC strings; calendar days are always
 * derived per creator time zone in the domain layer, never stored.
 */

type Migration = string | ((db: DatabaseSync) => void);

const POST_LIKES = `
  CREATE TABLE IF NOT EXISTS post_likes (
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    post_id TEXT NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL,
    PRIMARY KEY (user_id, post_id)
  );
  CREATE INDEX IF NOT EXISTS post_likes_post ON post_likes(post_id);
`;

const MIGRATIONS: Migration[] = [
  `
  CREATE TABLE users (
    id TEXT PRIMARY KEY,
    email TEXT NOT NULL UNIQUE COLLATE NOCASE,
    name TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    settings_json TEXT NOT NULL,
    telegram_user_id TEXT UNIQUE,
    telegram_name TEXT,
    created_at TEXT NOT NULL
  );

  CREATE TABLE sessions (
    token_hash TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    kind TEXT NOT NULL,
    created_at TEXT NOT NULL,
    expires_at TEXT NOT NULL
  );
  CREATE INDEX sessions_user ON sessions(user_id);

  CREATE TABLE link_tokens (
    token_hash TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    platform TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    used_at TEXT
  );

  -- user_id is NULL while a channel is unclaimed (bot added before the
  -- creator linked their account); it is claimed once ownership is proven.
  CREATE TABLE channels (
    id TEXT PRIMARY KEY,
    user_id TEXT REFERENCES users(id) ON DELETE CASCADE,
    platform TEXT NOT NULL,
    external_id TEXT NOT NULL,
    title TEXT NOT NULL,
    handle TEXT,
    status TEXT NOT NULL,
    status_detail TEXT,
    source TEXT NOT NULL,
    added_by_external_user TEXT,
    connected_at TEXT NOT NULL,
    last_event_at TEXT,
    member_count INTEGER,
    UNIQUE (platform, external_id)
  );
  CREATE INDEX channels_user ON channels(user_id);

  CREATE TABLE posts (
    id TEXT PRIMARY KEY,
    channel_id TEXT NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
    external_id TEXT NOT NULL,
    published_at TEXT NOT NULL,
    edited_at TEXT,
    kind TEXT NOT NULL,
    text_preview TEXT,
    url TEXT,
    source TEXT NOT NULL,
    metrics_json TEXT NOT NULL DEFAULT '{}',
    UNIQUE (channel_id, external_id)
  );
  CREATE INDEX posts_channel_time ON posts(channel_id, published_at);

  -- Reaction counts can arrive before we've stored the post (or for posts
  -- from before tracking); they're parked here and applied if the post appears.
  CREATE TABLE pending_metrics (
    platform TEXT NOT NULL,
    channel_external_id TEXT NOT NULL,
    post_external_id TEXT NOT NULL,
    metrics_json TEXT NOT NULL,
    received_at TEXT NOT NULL,
    PRIMARY KEY (platform, channel_external_id, post_external_id)
  );

  -- One row per (user, local date). The primary key is the idempotency
  -- guarantee: a reminder is claimed by inserting the row before sending.
  CREATE TABLE reminder_log (
    key TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    local_date TEXT NOT NULL,
    status TEXT NOT NULL,
    attempts INTEGER NOT NULL DEFAULT 0,
    message TEXT NOT NULL,
    last_error TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE INDEX reminder_log_user ON reminder_log(user_id, local_date);

  -- Development mode only: messages the simulated bot "sent".
  CREATE TABLE dev_outbox (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    text TEXT NOT NULL,
    created_at TEXT NOT NULL
  );

  -- Webhook update ids we've processed, so Telegram retries are no-ops.
  CREATE TABLE processed_updates (
    platform TEXT NOT NULL,
    update_id TEXT NOT NULL,
    received_at TEXT NOT NULL,
    PRIMARY KEY (platform, update_id)
  );
  `,
  // 2: public profiles, follows and channel stars.
  (db) => {
    db.exec(`
      ALTER TABLE users ADD COLUMN handle TEXT COLLATE NOCASE;
      ALTER TABLE users ADD COLUMN bio TEXT;
      ALTER TABLE users ADD COLUMN profile_public INTEGER NOT NULL DEFAULT 1;

      CREATE TABLE follows (
        follower_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        followee_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        created_at TEXT NOT NULL,
        PRIMARY KEY (follower_id, followee_id),
        CHECK (follower_id <> followee_id)
      );
      CREATE INDEX follows_followee ON follows(followee_id);

      CREATE TABLE channel_stars (
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        channel_id TEXT NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
        created_at TEXT NOT NULL,
        PRIMARY KEY (user_id, channel_id)
      );
      CREATE INDEX channel_stars_channel ON channel_stars(channel_id);
    `);
    // Give every existing account a handle derived from its name.
    const taken = new Set<string>();
    const users = db.prepare('SELECT id, name FROM users ORDER BY created_at').all() as { id: string; name: string }[];
    const set = db.prepare('UPDATE users SET handle = ? WHERE id = ?');
    for (const u of users) {
      const h = uniqueHandle(u.name, (c) => taken.has(c));
      taken.add(h);
      set.run(h, u.id);
    }
    db.exec('CREATE UNIQUE INDEX users_handle ON users(handle)');
  },
  // 3: admin roles, suspensions, last-seen and an audit log of admin actions.
  `
  ALTER TABLE users ADD COLUMN role TEXT NOT NULL DEFAULT 'user';
  ALTER TABLE users ADD COLUMN suspended_at TEXT;
  ALTER TABLE users ADD COLUMN last_seen_at TEXT;
  CREATE INDEX users_created ON users(created_at);

  -- No foreign keys: the log outlives the accounts it mentions.
  CREATE TABLE admin_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    admin_id TEXT NOT NULL,
    admin_name TEXT NOT NULL,
    action TEXT NOT NULL,
    target_id TEXT,
    target_label TEXT,
    detail TEXT,
    created_at TEXT NOT NULL
  );
  CREATE INDEX admin_log_time ON admin_log(created_at);
  `,
  // 4: settings managed in the admin panel (bot), and medal messages already sent.
  `
  CREATE TABLE app_settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  -- One row per (user, medal, tier) we've announced. The primary key makes
  -- each announcement happen at most once, even with concurrent updates.
  CREATE TABLE medal_notices (
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    medal_id TEXT NOT NULL,
    tier INTEGER NOT NULL,
    created_at TEXT NOT NULL,
    PRIMARY KEY (user_id, medal_id, tier)
  );

  ALTER TABLE users ADD COLUMN notify_medals INTEGER NOT NULL DEFAULT 1;
  `,
  // 5: profile pictures (a /media URL).
  `ALTER TABLE users ADD COLUMN avatar_url TEXT;`,
  // 6: profile links, like GitHub: a website and up to four social accounts.
  `
  ALTER TABLE users ADD COLUMN website TEXT;
  ALTER TABLE users ADD COLUMN socials_json TEXT NOT NULL DEFAULT '[]';
  `,
  // 7: attempt counters for rate limiting (fixed windows; old rows are swept daily).
  `
  CREATE TABLE rate_limits (
    key TEXT PRIMARY KEY,
    count INTEGER NOT NULL,
    expires_at TEXT NOT NULL
  );
  `,
  // 8: a README per channel (Markdown), like a GitHub repository's.
  `
  ALTER TABLE channels ADD COLUMN readme TEXT;
  ALTER TABLE channels ADD COLUMN readme_updated_at TEXT;
  ALTER TABLE channels ADD COLUMN readme_updated_by TEXT;
  `,
  // 9: a channel's Telegram admins (ids and roles only), for its contributors list.
  `
  CREATE TABLE channel_admins (
    channel_id TEXT NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
    telegram_user_id TEXT NOT NULL,
    role TEXT NOT NULL,
    PRIMARY KEY (channel_id, telegram_user_id)
  );
  CREATE INDEX channel_admins_user ON channel_admins(telegram_user_id);
  ALTER TABLE channels ADD COLUMN admins_checked_at TEXT;
  `,
  // 10: sign in with Telegram (confirmed in the bot) and password reset codes sent by the bot.
  `
  CREATE TABLE telegram_logins (
    -- Public id carried in the t.me link and the bot's buttons.
    id TEXT PRIMARY KEY,
    -- SHA-256 of the secret kept in the browser that started it (a cookie).
    token_hash TEXT NOT NULL UNIQUE,
    -- pending → opened (link tapped) → approved (confirmed) → used (signed in); or cancelled.
    status TEXT NOT NULL,
    telegram_user_id TEXT,
    user_id TEXT REFERENCES users(id) ON DELETE CASCADE,
    created_account INTEGER NOT NULL DEFAULT 0,
    time_zone TEXT NOT NULL,
    created_at TEXT NOT NULL,
    expires_at TEXT NOT NULL
  );

  -- At most one live code per account; a new request replaces it.
  CREATE TABLE password_resets (
    user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    code_hash TEXT NOT NULL,
    attempts INTEGER NOT NULL DEFAULT 0,
    expires_at TEXT NOT NULL
  );
  `,
  // 11: Tally's own account (see system.ts): a contributor on every channel, edited by admins.
  (db) => {
    const taken = (h: string) => !!db.prepare('SELECT 1 FROM users WHERE handle = ?').get(h);
    const handle = taken(TALLY_HANDLE) ? uniqueHandle('Tally bot', taken) : TALLY_HANDLE;
    const settings = {
      cadence: { kind: 'weekly', postsPerWeek: 3 },
      timeZone: 'UTC',
      weekStartsOn: 1,
      pauses: [],
      reminders: { enabled: false, time: '18:00', days: [], quietHours: { start: '22:00', end: '08:00' } },
    };
    db.prepare(
      `INSERT OR IGNORE INTO users (id, email, name, password_hash, settings_json, created_at, handle, bio, profile_public, role, notify_medals)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, 'user', 0)`,
    ).run(TALLY_USER_ID, 'tally@system.invalid', 'Tally', '!', JSON.stringify(settings), new Date().toISOString(), handle, 'The bot that keeps count. Tally is an admin on every channel it tracks.');
  },
  // 12: the linked Telegram account's public @username, shown in Settings.
  `ALTER TABLE users ADD COLUMN telegram_username TEXT;`,
  // 13: where a forwarded post came from (JSON ForwardOrigin); NULL for posts written in the channel.
  `ALTER TABLE posts ADD COLUMN forwarded_from TEXT;`,
  // 14: albums. Telegram sends an album's photos, videos or files as separate
  // messages; they're stored as one post (group_id, media_count) with one
  // post_members row per message, so edits and reactions on any of them land.
  `
  ALTER TABLE posts ADD COLUMN group_id TEXT;
  ALTER TABLE posts ADD COLUMN media_count INTEGER NOT NULL DEFAULT 1;
  CREATE INDEX posts_group ON posts(channel_id, group_id);
  CREATE TABLE post_members (
    channel_id TEXT NOT NULL,
    external_id TEXT NOT NULL,
    post_id TEXT NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
    published_at TEXT NOT NULL,
    edited_at TEXT,
    kind TEXT NOT NULL,
    text_preview TEXT,
    url TEXT,
    metrics_json TEXT NOT NULL DEFAULT '{}',
    PRIMARY KEY (channel_id, external_id)
  );
  CREATE INDEX post_members_post ON post_members(post_id);
  `,
  // 15: when the channel was created on Telegram (its "channel created" service message), once known.
  `ALTER TABLE channels ADD COLUMN tg_created_at TEXT;`,
  // 16: live streams (Telegram video chats) in channels: when, and how long.
  `
  CREATE TABLE live_streams (
    id TEXT PRIMARY KEY,
    channel_id TEXT NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
    started_at TEXT NOT NULL,
    ended_at TEXT,
    duration_sec INTEGER,
    start_message_id TEXT,
    end_message_id TEXT
  );
  CREATE INDEX live_streams_channel ON live_streams(channel_id, started_at);
  `,
  // 17: a channel's new photos and names, from Telegram's service messages; shown on the grid like live streams.
  `
  CREATE TABLE channel_changes (
    id TEXT PRIMARY KEY,
    channel_id TEXT NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
    kind TEXT NOT NULL,
    at TEXT NOT NULL,
    message_id TEXT NOT NULL,
    title TEXT,
    UNIQUE (channel_id, message_id)
  );
  CREATE INDEX channel_changes_channel ON channel_changes(channel_id, at);
  `,
  // 18: how Tally gets a channel's new posts: 'bot' (the bot is an admin and Telegram
  // pushes them) or 'description' (proven with a code in the description; read every few minutes).
  `ALTER TABLE channels ADD COLUMN tracked_by TEXT NOT NULL DEFAULT 'bot';`,
  // 19: which feed posts each person has scrolled past, so For you shows something new; only ids, kept 14 days.
  `
  CREATE TABLE feed_seen (
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    post_id TEXT NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
    seen_at TEXT NOT NULL,
    PRIMARY KEY (user_id, post_id)
  );
  CREATE INDEX feed_seen_at ON feed_seen(seen_at);
  `,
  // 20: announcements admins send through the bot, and each person's switch for them.
  `
  ALTER TABLE users ADD COLUMN notify_announcements INTEGER NOT NULL DEFAULT 1;
  CREATE TABLE announcements (
    id TEXT PRIMARY KEY,
    admin_id TEXT,
    admin_name TEXT NOT NULL,
    text TEXT NOT NULL,
    button_text TEXT,
    button_url TEXT,
    audience TEXT NOT NULL,
    target_user_id TEXT,
    status TEXT NOT NULL,
    total INTEGER NOT NULL DEFAULT 0,
    sent INTEGER NOT NULL DEFAULT 0,
    failed INTEGER NOT NULL DEFAULT 0,
    blocked INTEGER NOT NULL DEFAULT 0,
    cursor TEXT,
    created_at TEXT NOT NULL,
    finished_at TEXT
  );
  CREATE INDEX announcements_created ON announcements(created_at);
  `,
  // 21: likes on posts, given on Tally: one per person per post. Only the counts are shown.
  POST_LIKES,
  // 22: a development database that ran an earlier 21 (likes and dislikes in
  // post_votes) keeps its likes in post_likes; dislikes are gone.
  (db) => {
    db.exec(POST_LIKES);
    if (db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'post_votes'").get()) {
      db.exec(`
        INSERT OR IGNORE INTO post_likes (user_id, post_id, created_at) SELECT user_id, post_id, created_at FROM post_votes WHERE value = 1;
        DROP TABLE post_votes;
      `);
    }
  },
  // 23: bookmarks on posts, private to each person: only the counts are shown.
  // Both lists open newest first on the Saved page.
  `
  CREATE TABLE IF NOT EXISTS post_saves (
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    post_id TEXT NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL,
    PRIMARY KEY (user_id, post_id)
  );
  CREATE INDEX IF NOT EXISTS post_saves_post ON post_saves(post_id);
  CREATE INDEX IF NOT EXISTS post_saves_user ON post_saves(user_id, created_at);
  CREATE INDEX IF NOT EXISTS post_likes_user ON post_likes(user_id, created_at);
  `,
];

function migrate(db: DatabaseSync) {
  const { user_version: version } = db.prepare('PRAGMA user_version').get() as { user_version: number };
  for (let i = version; i < MIGRATIONS.length; i++) {
    db.exec('BEGIN');
    try {
      const m = MIGRATIONS[i]!;
      if (typeof m === 'string') db.exec(m);
      else m(db);
      db.exec(`PRAGMA user_version = ${i + 1}`);
      db.exec('COMMIT');
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    }
  }
}

/**
 * Columns added by name rather than by migration number, so they apply
 * whatever order other migrations land in. Each is added once, if missing.
 */
const COLUMNS: { table: string; column: string; definition: string }[] = [
  // A channel its owner chose to keep to themselves: hidden from everyone else.
  { table: 'channels', column: 'hidden', definition: 'INTEGER NOT NULL DEFAULT 0' },
];

function ensureColumns(db: DatabaseSync) {
  for (const c of COLUMNS) {
    const have = (db.prepare(`PRAGMA table_info(${c.table})`).all() as { name: string }[]).some((r) => r.name === c.column);
    if (!have) db.exec(`ALTER TABLE ${c.table} ADD COLUMN ${c.column} ${c.definition}`);
  }
}

const globalForDb = globalThis as unknown as { __emberlyDb?: DatabaseSync };

// Reset whenever this module is (re)loaded, so a dev server that keeps the
// connection across hot reloads still applies newly added migrations.
let migrated = false;

/**
 * The database holds password hashes and, unless they come from environment
 * variables, the bot token and MTProto session. Keep the data folder and the
 * database files readable by this process's user only.
 */
function restrictPermissions(file: string) {
  if (process.platform === 'win32') return;
  try {
    // turbopackIgnore: runtime paths in the data folder, not files to bundle.
    chmodSync(/*turbopackIgnore: true*/ config.dataDir, 0o700);
    for (const f of [file, `${file}-wal`, `${file}-shm`]) if (existsSync(/*turbopackIgnore: true*/ f)) chmodSync(/*turbopackIgnore: true*/ f, 0o600);
  } catch (e) {
    console.warn('[db] could not restrict file permissions', e);
  }
}

export function getDb(): DatabaseSync {
  if (!globalForDb.__emberlyDb) {
    mkdirSync(config.dataDir, { recursive: true });
    const file = path.join(config.dataDir, 'emberly.db');
    const db = new DatabaseSync(file);
    db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
    restrictPermissions(file);
    globalForDb.__emberlyDb = db;
  }
  if (!migrated) {
    migrate(globalForDb.__emberlyDb);
    ensureColumns(globalForDb.__emberlyDb);
    migrated = true;
  }
  return globalForDb.__emberlyDb;
}

export function transaction<T>(fn: () => T): T {
  const db = getDb();
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}
