'use client';

import { useEffect, useState } from 'react';
import { IconMoon, IconSun } from './icons';

/**
 * Toggles light/dark. The app is dark unless the visitor picks light.
 * `icon` is a bare button (auth pages, landing); `menu` is an item for the
 * account menu; `link` is a small text button (the footer).
 */
export function ThemeToggle({ variant = 'icon' }: { variant?: 'icon' | 'menu' | 'link' }) {
  const [dark, setDark] = useState<boolean | null>(null);

  useEffect(() => {
    const explicit = document.documentElement.dataset.theme;
    setDark(explicit !== 'light');
  }, []);

  const toggle = () => {
    const next = !dark;
    setDark(next);
    document.documentElement.dataset.theme = next ? 'dark' : 'light';
    try {
      localStorage.setItem('emberly-theme', next ? 'dark' : 'light');
    } catch {}
  };

  const label = dark ? 'Light theme' : 'Dark theme';
  if (variant === 'menu') {
    return (
      <button type="button" className="menu-item" onClick={toggle}>
        {dark ? <IconSun size={16} /> : <IconMoon size={16} />} {dark === null ? 'Theme' : label}
      </button>
    );
  }
  if (variant === 'link') {
    return (
      <button type="button" className="site-foot-theme" onClick={toggle}>
        {dark ? <IconSun size={13} /> : <IconMoon size={13} />} {dark === null ? 'Theme' : label}
      </button>
    );
  }
  return (
    <button type="button" className="icon-btn" onClick={toggle} aria-label={dark ? 'Switch to light theme' : 'Switch to dark theme'}>
      {dark ? <IconSun size={17} /> : <IconMoon size={17} />}
    </button>
  );
}
