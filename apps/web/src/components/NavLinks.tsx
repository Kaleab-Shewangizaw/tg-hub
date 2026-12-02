'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { IconCompass, IconHome, IconLink, IconSliders } from './icons';

const LINKS = [
  { href: '/dashboard', label: 'Overview', Icon: IconHome },
  { href: '/explore', label: 'Explore', Icon: IconCompass },
  { href: '/dashboard/channels', label: 'Channels', Icon: IconLink },
  { href: '/dashboard/settings', label: 'Settings', Icon: IconSliders },
];

export function NavLinks({ variant }: { variant: 'top' | 'bottom' }) {
  const path = usePathname();
  return (
    <nav className={variant === 'top' ? 'topnav' : 'bottomnav'} aria-label="Main">
      {LINKS.map(({ href, label, Icon }) => {
        const active = href === '/dashboard' ? path === '/dashboard' : path.startsWith(href);
        return (
          <Link key={href} href={href} aria-current={active ? 'page' : undefined}>
            {variant === 'bottom' ? <Icon size={22} /> : null}
            {label}
          </Link>
        );
      })}
    </nav>
  );
}
