'use client';

import { useRouter } from 'next/navigation';

/**
 * A feed card that opens the post's own page when clicked anywhere, like a
 * tweet: except on its links and buttons (pictures, spoilers), or when the
 * click ends a text selection. Cmd/Ctrl-click opens it in a new tab. The
 * card's timestamp is a real link to the same page, for keyboards and screen
 * readers.
 */
export function PostCardLink({ href, className, feedId, children }: { href: string; className: string; feedId?: string; children: React.ReactNode }) {
  const router = useRouter();
  return (
    <li
      className={className}
      data-feed-id={feedId}
      onClick={(e) => {
        if ((e.target as Element).closest('a, button, [tabindex], dialog')) return;
        if (window.getSelection()?.toString()) return;
        if (e.metaKey || e.ctrlKey) window.open(href, '_blank', 'noopener');
        else router.push(href);
      }}
    >
      {children}
    </li>
  );
}
