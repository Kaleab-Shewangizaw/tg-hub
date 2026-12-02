'use client';

import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useRef, useState, useTransition } from 'react';
import { IconSearch } from './icons';

const EXPLORE = '/explore';

/**
 * Search for people and channels. On Explore, results follow as you type (the
 * URL keeps ?q= so a search can be shared or reloaded); anywhere else, Enter
 * opens Explore with the results. Without JavaScript it's a plain GET form.
 */
function SearchBox({ className, shortcut = false }: { className: string; shortcut?: boolean }) {
  const router = useRouter();
  const onExplore = usePathname() === EXPLORE;
  const q = useSearchParams().get('q') ?? '';
  const urlValue = onExplore ? q : '';
  const [value, setValue] = useState(urlValue);
  const [pending, start] = useTransition();
  const input = useRef<HTMLInputElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Follow the URL (back/forward, leaving Explore), unless they're typing here.
  useEffect(() => {
    if (document.activeElement !== input.current) setValue(urlValue);
  }, [urlValue]);

  useEffect(() => () => (timer.current ? clearTimeout(timer.current) : undefined), []);

  // "/" jumps to the search box, as on most sites with one.
  useEffect(() => {
    if (!shortcut) return;
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (e.key !== '/' || e.metaKey || e.ctrlKey || e.altKey || t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)) return;
      if (!input.current?.offsetParent) return; // Hidden at this width.
      e.preventDefault();
      input.current.focus();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [shortcut]);

  const go = (raw: string, how: 'push' | 'replace') => {
    const term = raw.trim();
    const href = term ? `${EXPLORE}?q=${encodeURIComponent(term)}` : EXPLORE;
    start(() => (how === 'push' ? router.push(href) : router.replace(href, { scroll: false })));
  };

  return (
    <form
      className={className}
      role="search"
      action={EXPLORE}
      onSubmit={(e) => {
        e.preventDefault();
        if (timer.current) clearTimeout(timer.current);
        go(value, onExplore ? 'replace' : 'push');
      }}
    >
      <IconSearch size={16} className="xsearch-icon" />
      <input
        ref={input}
        type="search"
        name="q"
        className="input"
        value={value}
        onChange={(e) => {
          const next = e.target.value;
          setValue(next);
          if (!onExplore) return;
          if (timer.current) clearTimeout(timer.current);
          timer.current = setTimeout(() => go(next, 'replace'), 250);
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

/** The header's search box; on narrow screens, an icon that opens Explore (which has its own box there). */
export function HeaderSearch() {
  return (
    <>
      <SearchBox className="xsearch xsearch-header" shortcut />
      <Link href={EXPLORE} className="icon-btn xsearch-header-icon" aria-label="Search people and channels">
        <IconSearch size={18} />
      </Link>
    </>
  );
}

/** Explore's own search box, shown on narrow screens where the header only has the icon. */
export function ExploreSearch() {
  return <SearchBox className="xsearch xsearch-page" />;
}
