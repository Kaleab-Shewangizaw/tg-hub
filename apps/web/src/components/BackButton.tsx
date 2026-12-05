'use client';

import { useRouter } from 'next/navigation';
import { IconChevron } from './icons';

/** Back to where the visitor came from on Tally; to `fallback` when they arrived from elsewhere. */
export function BackButton({ fallback, label }: { fallback: string; label: string }) {
  const router = useRouter();
  return (
    <button
      type="button"
      className="back-btn"
      onClick={() => {
        const fromHere = document.referrer && new URL(document.referrer).origin === window.location.origin;
        if (fromHere && window.history.length > 1) router.back();
        else router.push(fallback);
      }}
    >
      <IconChevron size={18} className="back-btn-icon" /> {label}
    </button>
  );
}
