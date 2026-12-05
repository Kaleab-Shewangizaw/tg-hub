import type { Metadata } from 'next';
import { Suspense } from 'react';
import { clearApiCredentialsAction, removeBotAction, signOutReaderAction, webhookInfo } from '@/app/actions/bot';
import { ConfirmSubmit } from '@/components/admin/AdminForms';
import { BotStatusRows } from '@/components/admin/BotStatus';
import { ApiCredentialsForm, DeliveryForm, HistoryLimitsForm, ReaderSignInForm, RunRemindersButton, TestMessageButton, TokenForm } from '@/components/admin/BotForms';
import { ago } from '@/components/admin/format';
import { PanelSkeleton } from '@/components/Skeletons';
import { requireAdmin } from '@/server/auth';
import { botSettings, KEYS } from '@/server/botSettings';
import { config } from '@/server/config';
import { DEFAULT_HISTORY_LIMITS, historyLimits } from '@/server/history';
import { readerAccount, readerError, readerPendingStep } from '@/server/reader';
import * as repo from '@/server/repo';

export const metadata: Metadata = { title: 'Bot' };

export default function AdminBotPage() {
  return (
    <>
      <div className="page-head">
        <div>
          <p className="eyebrow">Admin</p>
          <h1>Telegram bot</h1>
          <p className="page-head-desc">The bot verifies channels, records posts and reactions, and sends reminders and medal messages.</p>
        </div>
      </div>
      <Suspense fallback={<PanelSkeleton rows={2} />}>
        <Bot />
      </Suspense>
    </>
  );
}

async function Bot() {
  const admin = await requireAdmin();
  const s = botSettings();
  const connected = !!s.botToken;
  const hook = connected && s.delivery === 'webhook' ? await webhookInfo() : null;
  const lastPoll = repo.getAppSetting(KEYS.lastPoll);
  const pollError = repo.getAppSetting(KEYS.lastPollError);
  const lastRun = (() => {
    try {
      return JSON.parse(repo.getAppSetting(KEYS.lastReminderRun) ?? 'null') as { at: string; sent: number; checked: number } | null;
    } catch {
      return null;
    }
  })();
  const linked = repo.countTelegramLinked();
  const reader = readerAccount();
  const readerProblem = readerError();

  const rows: { label: string; value: string; tone?: 'ok' | 'warn' }[] = [
    { label: 'Bot', value: connected ? (s.botUsername ? `@${s.botUsername}` : 'Connected') : 'Not connected', tone: connected ? 'ok' : 'warn' },
    { label: 'Mode', value: connected ? 'Live' : 'Development (simulator)' },
    { label: 'Updates', value: s.delivery === 'webhook' ? 'Webhook' : 'Polling from this server' },
  ];
  if (connected && s.delivery === 'polling') {
    rows.push(pollError ? { label: 'Last poll', value: pollError, tone: 'warn' } : { label: 'Last poll', value: lastPoll ? ago(lastPoll) : 'Starting…', tone: lastPoll ? 'ok' : undefined });
  }
  if (hook) {
    rows.push({ label: 'Webhook', value: hook.url || 'Not registered', tone: hook.url ? 'ok' : 'warn' });
    if (hook.lastError) rows.push({ label: 'Last webhook error', value: hook.lastError, tone: 'warn' });
    if (hook.pending) rows.push({ label: 'Waiting updates', value: String(hook.pending) });
  }
  rows.push({ label: 'Reminder job', value: lastRun ? `${ago(lastRun.at)} · ${lastRun.sent} sent` : 'Runs every 5 minutes while the bot is live' });
  rows.push({ label: 'Your Telegram', value: admin.telegramUserId ? `Linked${admin.telegramName ? ` as ${admin.telegramName}` : ''}` : 'Not linked (needed for test messages)', tone: admin.telegramUserId ? 'ok' : undefined });

  return (
    <div className="adm-cols">
      <div className="stack">
        <section className="panel" aria-labelledby="status-h">
          <div className="panel-head">
            <h2 id="status-h" className="panel-title">
              Status
            </h2>
          </div>
          <BotStatusRows rows={rows} />
          {connected ? (
            <div className="adm-inline-actions">
              <TestMessageButton />
              <RunRemindersButton />
            </div>
          ) : null}
        </section>

        <section className="panel" aria-labelledby="msgs-h">
          <div className="panel-head">
            <h2 id="msgs-h" className="panel-title">
              What the bot sends
            </h2>
          </div>
          <ul className="bot-msgs">
            <li>
              <strong>Daily reminder</strong>
              <span className="small muted">At most one a day, at each person’s chosen time, only if their goal isn’t met yet and never in quiet hours.</span>
            </li>
            <li>
              <strong>New medal</strong>
              <span className="small muted">When someone earns a medal or a higher tier (×2, ×3, ×4). People can turn this off in Settings.</span>
            </li>
            <li>
              <strong>Account linked</strong>
              <span className="small muted">A confirmation when someone presses Start from their Tally link.</span>
            </li>
          </ul>
          <p className="faint small">Messages only reach people who linked their Telegram account: {linked} {linked === 1 ? 'person' : 'people'} so far.</p>
        </section>
      </div>

      <div className="stack">
        <section className="panel" aria-labelledby="token-h">
          <div className="panel-head">
            <h2 id="token-h" className="panel-title">
              {connected ? 'Bot token' : 'Connect your bot'}
            </h2>
          </div>
          {!connected ? (
            <ol className="howto bot-steps">
              <li>
                Open <strong>@BotFather</strong> in Telegram and send <span className="code">/newbot</span>.
              </li>
              <li>Pick a name and a username ending in “bot”.</li>
              <li>Copy the token it gives you and paste it below.</li>
            </ol>
          ) : null}
          {s.fromEnv.botToken ? (
            <p className="small muted">Set by TELEGRAM_BOT_TOKEN in the server environment. Remove it there to manage the bot here.</p>
          ) : (
            <TokenForm connected={connected} locked={false} />
          )}
          {connected && !s.fromEnv.botToken ? (
            <form action={removeBotAction} className="adm-remove-bot">
              <ConfirmSubmit message="Disconnect the bot? Tracking, reminders and medal messages stop until you connect one again." className="btn btn-sm btn-ghost btn-warn">
                Disconnect bot
              </ConfirmSubmit>
            </form>
          ) : null}
          <p className="faint small">The token is stored in this server’s database and only admins can change it. Anyone with the token controls the bot, so keep it private.</p>
        </section>

        {connected ? (
          <section className="panel" aria-labelledby="delivery-h">
            <div className="panel-head">
              <h2 id="delivery-h" className="panel-title">
                How updates arrive
              </h2>
            </div>
            <DeliveryForm current={s.delivery} httpsReady={config.appUrl.startsWith('https://')} />
          </section>
        ) : null}

        {connected ? (
          <section className="panel" aria-labelledby="history-h">
            <div className="panel-head">
              <h2 id="history-h" className="panel-title">
                Channel history
              </h2>
              <span className={`chip ${s.apiId && s.apiHash ? 'chip-mint' : 'chip-outline'}`}>{s.apiId && s.apiHash ? 'On' : 'Off'}</span>
            </div>
            <p className="small muted" style={{ marginBottom: 14 }}>
              The Bot API only delivers posts made after the bot joins. With these app credentials, the bot also reads a channel’s earlier posts (over MTProto) as soon as the channel is connected. Create them at{' '}
              <a href="https://my.telegram.org/apps" target="_blank" rel="noreferrer" className="text-link">
                my.telegram.org
              </a>{' '}
              → API development tools.
            </p>
            {s.fromEnv.api ? (
              <p className="small muted">Set by TELEGRAM_API_ID and TELEGRAM_API_HASH in the server environment.</p>
            ) : (
              <ApiCredentialsForm saved={!!(s.apiId && s.apiHash)} />
            )}
            {s.apiId && s.apiHash && !s.fromEnv.api ? (
              <form action={clearApiCredentialsAction} className="adm-remove-bot">
                <ConfirmSubmit message="Remove the api_id and api_hash? Channels already fetched keep their posts." className="btn btn-sm btn-ghost btn-warn">
                  Remove credentials
                </ConfirmSubmit>
              </form>
            ) : null}
            <p className="faint small">These identify this Tally server as an app, not a person. The bot still signs in with its own token, so nobody’s Telegram account is used.</p>
          </section>
        ) : null}

        {connected && s.apiId && s.apiHash ? (
          <section className="panel" aria-labelledby="reader-h">
            <div className="panel-head">
              <h2 id="reader-h" className="panel-title">
                Reader account
              </h2>
              <span className={`chip ${reader ? 'chip-mint' : 'chip-outline'}`}>{reader ? 'On' : 'Off'}</span>
            </div>
            <p className="small muted" style={{ marginBottom: 14 }}>
              Telegram hides reaction counts from bots, so the bot only sees reactions that happen after it joins a channel. A regular Telegram account signed in here reads the reactions on every post, old and new, along with views and forwards. Public channels need nothing more; for a private channel, join it with this account.
            </p>
            {readerProblem ? (
              <p className="err small" role="alert" style={{ marginBottom: 14 }}>
                {readerProblem}
              </p>
            ) : null}
            {reader ? (
              <>
                <BotStatusRows
                  rows={[
                    { label: 'Signed in as', value: `${reader.name}${reader.username ? ` (@${reader.username})` : ''}`, tone: 'ok' },
                    { label: 'Phone', value: `Ends in ${reader.phoneHint}` },
                    { label: 'Since', value: ago(reader.signedInAt) },
                  ]}
                />
                <form action={signOutReaderAction} className="adm-remove-bot">
                  <ConfirmSubmit message="Sign out the reader account? Reactions on older posts stop updating; new reactions still arrive through the bot." className="btn btn-sm btn-ghost btn-warn">
                    Sign out
                  </ConfirmSubmit>
                </form>
              </>
            ) : (
              <ReaderSignInForm start={readerPendingStep() ?? { step: 'phone', error: null }} />
            )}
            <p className="faint small">Use an account made just for this, never your personal one. Its session is stored in this server’s database and its backups, and gives full access to that account. Signing out here ends the session on Telegram too.</p>
          </section>
        ) : null}

        {connected ? (
          <section className="panel" aria-labelledby="limits-h">
            <div className="panel-head">
              <h2 id="limits-h" className="panel-title">
                History fetch limits
              </h2>
            </div>
            <p className="small muted" style={{ marginBottom: 14 }}>
              How often people can press “Fetch again” on a channel. Fetches are heavy and every channel shares one bot, so Telegram may slow the bot down if these are off and people fetch a lot. The first fetch when a channel connects is never limited, and at most two fetches run at once.
            </p>
            <HistoryLimitsForm current={historyLimits()} defaults={DEFAULT_HISTORY_LIMITS} />
          </section>
        ) : null}
      </div>
    </div>
  );
}
