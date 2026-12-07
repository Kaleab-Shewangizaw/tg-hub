'use client';

import { usePathname, useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { IconChevron } from './icons';

/**
 * The pages visited in this tab since Tally loaded, as a stack: a page that
 * is the one before the last is a step back (the browser's Back), anything
 * else a step forward. `document.referrer` can't say this: it stays what it
 * was when the tab first loaded, however far the visitor has clicked since.
 */
const visited: string[] = [];

/** Keeps `visited` up to date; rendered once, in the root layout. */
export function NavHistory() {
  const path = usePathname();
  useEffect(() => {
    if (visited.at(-1) === path) return;
    if (visited.at(-2) === path) visited.pop();
    else visited.push(path);
  }, [path]);
  return null;
}

/** Back to where the visitor came from on Tally; to `fallback` when they arrived here from elsewhere. */
export function BackButton({ fallback, label }: { fallback: string; label: string }) {
  const router = useRouter();
  return (
    <button
      type="button"
      className="back-btn"
      onClick={() => {
        if (visited.length > 1) router.back();
        else router.push(fallback);
      }}
    >
      <IconChevron size={18} className="back-btn-icon" /> {label}
    </button>
  );
}
