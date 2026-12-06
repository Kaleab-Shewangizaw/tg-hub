import Link from 'next/link';
import { Suspense } from 'react';
import { signOutAction } from '@/app/actions/auth';
import { currentUser, isAdmin } from '@/server/auth';
import { telegramMode } from '@/server/botSettings';
import type { UserRecord } from '@/server/repo';
import { Avatar } from './Avatar';
import { HeaderSearch } from './ExploreSearch';
import { IconBookmark, IconLogout, IconShield, IconSliders, IconStar, IconUser, Logo } from './icons';
import { MenuDetails } from './MenuDetails';
import { NavLinks } from './NavLinks';
import { SiteFooter } from './SiteFooter';
import { TelegramGate } from './TelegramGate';
import { ThemeToggle } from './ThemeToggle';

/**
 * Page chrome shared by the signed-in app and public pages (profiles,
 * explore). Signed-in visitors get the app navigation and account menu;
 * everyone else gets Sign in / Get started.
 */
export function SiteShell({ children }: { children: React.ReactNode }) {
  return (
    <div className="shell">
      <header className="topbar">
        <div className="topbar-inner">
          <Suspense fallback={<HeaderFallback />}>
            <HeaderSession />
          </Suspense>
        </div>
      </header>
      <main id="main" className="main">
        {children}
        <SiteFooter />
      </main>
      <Suspense fallback={null}>
        <BottomNav />
      </Suspense>
    </div>
  );
}

function Brand({ href }: { href: string }) {
  return (
    <Link href={href} className="brand" aria-label="Tally">
      <Logo /> <span className="brand-word">Tally</span>
    </Link>
  );
}

function HeaderFallback() {
  return (
    <>
      <Brand href="/" />
      <div className="topbar-right">
        <span className="avatar-btn skeleton" />
      </div>
    </>
  );
}

async function HeaderSession() {
  const user = await currentUser();
  if (!user) {
    return (
      <>
        <Brand href="/" />
        <div className="topbar-right">
          <HeaderSearch />
          <Link href="/sign-in" className="btn btn-ghost btn-sm">
            Sign in
          </Link>
          <Link href="/sign-up" className="btn btn-sm">
            Get started
          </Link>
        </div>
      </>
    );
  }
  return (
    <>
      <Brand href="/dashboard" />
      <NavLinks variant="top" />
      <div className="topbar-right">
        <HeaderSearch />
        <UserMenu user={user} />
      </div>
      {/* Liking, starring and following ask to link Telegram first. */}
      {user.telegramUserId ? null : <TelegramGate mode={telegramMode()} />}
    </>
  );
}

async function BottomNav() {
  const user = await currentUser();
  return user ? <NavLinks variant="bottom" /> : null;
}

function UserMenu({ user }: { user: UserRecord }) {
  return (
    <MenuDetails className="menu">
      <summary className="avatar-summary" aria-label={`Account menu for ${user.name}`} title={user.name}>
        <Avatar name={user.name} seed={user.handle} src={user.avatarUrl} size={30} />
      </summary>
      <div className="menu-pop">
        <div className="menu-who">
          <p className="menu-name">{user.name}</p>
          <p className="faint small">@{user.handle}</p>
        </div>
        <Link href={`/u/${user.handle}`} className="menu-item">
          <IconUser size={16} /> Your profile
        </Link>
        <Link href="/dashboard/saved" className="menu-item">
          <IconBookmark size={16} /> Saved and liked
        </Link>
        <Link href="/dashboard/stars" className="menu-item">
          <IconStar size={16} /> Starred channels
        </Link>
        <Link href="/dashboard/settings" className="menu-item">
          <IconSliders size={16} /> Settings
        </Link>
        {isAdmin(user) ? (
          <Link href="/admin" className="menu-item">
            <IconShield size={16} /> Admin
          </Link>
        ) : null}
        <ThemeToggle variant="menu" />
        <form action={signOutAction}>
          <button type="submit" className="menu-item">
            <IconLogout size={16} /> Sign out
          </button>
        </form>
      </div>
    </MenuDetails>
  );
}
