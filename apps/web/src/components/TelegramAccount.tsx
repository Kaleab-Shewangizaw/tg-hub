import Link from 'next/link';
import { IconTelegram } from './icons';

/**
 * Settings → Telegram: which Telegram account this Tally account is linked to.
 * Linking is one-time, so there's no unlink; this only shows who it is.
 */
export function TelegramAccount({ name, username, linked }: { name: string | null; username: string | null; linked: boolean }) {
  return (
    <section className="set-section" id="telegram" aria-labelledby="tg-h">
      <div className="set-section-head">
        <h2 id="tg-h" className="set-section-title">
          Telegram
        </h2>
        <p className="set-section-desc">Reminders and medal messages arrive in your chat with the Tally bot.</p>
      </div>
      <div className="set-card">
        <div className="set-row">
          <div className="set-row-text">
            <span>Linked account</span>
            <span className="hint">One Telegram account per Tally account. A link is permanent and can’t be moved to another account.</span>
          </div>
          {linked ? (
            <div className="tg-linked">
              <IconTelegram size={16} />
              <span>
                <strong>{name ?? 'Telegram account'}</strong>
                {username ? (
                  <a href={`https://t.me/${username}`} target="_blank" rel="noopener noreferrer" className="faint">
                    @{username}
                  </a>
                ) : (
                  <span className="faint">No public @username</span>
                )}
              </span>
            </div>
          ) : (
            <Link href="/dashboard/channels" className="btn btn-sm btn-accent">
              <IconTelegram size={15} /> Link Telegram
            </Link>
          )}
        </div>
      </div>
    </section>
  );
}
