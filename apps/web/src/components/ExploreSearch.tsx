'use client';

import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useRef, useState, useTransition } from 'react';
import { IconSearch } from './icons';

/**
 * Explore's search box. Results follow as you type (the URL keeps ?q= so a
 * search can be shared or reloaded); without JavaScript it's a plain form.
 */
export function ExploreSearch({ initial }: { initial: string }) {
  const router = useRouter();
  const path = usePathname();
  const [value, setValue] = useState(initial);
  const [pending, start] = useTransition();
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => () => (timer.current ? clearTimeout(timer.current) : undefined), []);

  const go = (q: string) => {
    const term = q.trim();
    start(() => router.replace(term ? `${path}?q=${encodeURIComponent(term)}` : path, { scroll: false }));
  };

  return (
    <form
      className="xsearch"
      role="search"
      action={path}
      onSubmit={(e) => {
        e.preventDefault();
        if (timer.current) clearTimeout(timer.current);
        go(value);
      }}
    >
      <IconSearch size={18} className="xsearch-icon" />
      <input
        type="search"
        name="q"
        className="input"
        value={value}
        onChange={(e) => {
          const q = e.target.value;
          setValue(q);
          if (timer.current) clearTimeout(timer.current);
          timer.current = setTimeout(() => go(q), 250);
        }}
        placeholder="Search people and channels"
        aria-label="Search people and channels"
        autoComplete="off"
        autoCapitalize="none"
        spellCheck={false}
        maxLength={60}
        aria-busy={pending || undefined}
      />
    </form>
  );
}
