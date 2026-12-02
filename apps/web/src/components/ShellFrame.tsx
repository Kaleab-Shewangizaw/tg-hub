'use client';

import { usePathname } from 'next/navigation';

/**
 * The page frame. On the dashboard it's marked `is-dashboard`, which drops
 * the site's centred column and top padding so the dashboard can fill the
 * window edge to edge, like GitHub's home page.
 */
export function ShellFrame({ children }: { children: React.ReactNode }) {
  const dashboard = usePathname() === '/dashboard';
  return <div className={`shell${dashboard ? ' is-dashboard' : ''}`}>{children}</div>;
}
