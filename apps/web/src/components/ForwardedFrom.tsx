import Link from 'next/link';
import type { ForwardOrigin } from '@emberly/core';
import { IconForward } from './icons';

/** "@name" or the source's title, for labels. */
export const forwardName = (f: ForwardOrigin) => (f.username ? `@${f.username}` : f.title);

/** Where a forward links to: its Tally channel page, else its public Telegram post or profile. */
export function forwardHref(f: ForwardOrigin): { href: string; internal: boolean } | null {
  if (f.appPath) return { href: f.appPath, internal: true };
  if (f.username) return { href: `https://t.me/${f.username}${f.kind === 'channel' && f.messageId ? `/${f.messageId}` : ''}`, internal: false };
  return null;
}

/**
 * "Forwarded from …": plain text inside a post row (rows are buttons, so no
 * nested links), or a link in the post dialog.
 */
export function ForwardedFrom({ from, link = false, className = '' }: { from: ForwardOrigin; link?: boolean; className?: string }) {
  const target = link ? forwardHref(from) : null;
  const name = from.title;
  return (
    <span className={`fwd ${className}`.trim()}>
      <IconForward size={13} />
      <span>
        Forwarded from{' '}
        {target ? (
          target.internal ? (
            <Link href={target.href} className="fwd-link">
              {name}
            </Link>
          ) : (
            <a href={target.href} target="_blank" rel="noopener noreferrer nofollow" className="fwd-link">
              {from.username ? `@${from.username}` : name}
            </a>
          )
        ) : (
          <b>{link ? name : forwardName(from)}</b>
        )}
      </span>
    </span>
  );
}
