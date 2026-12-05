import type { Metadata } from 'next';
import Link from 'next/link';
import { Logo } from '@/components/icons';
import { SessionCta } from '@/components/SessionCta';
import { SiteFooter } from '@/components/SiteFooter';
import { ThemeToggle } from '@/components/ThemeToggle';
import { DemoDashboard } from './DemoDashboard';

export const metadata: Metadata = {
  title: 'Demo',
  description: 'Try Tally with a sample Telegram channel: a year of posts as squares on a calendar, streaks, medals and stats.',
  alternates: { canonical: '/demo' },
};

export default function DemoPage() {
  return (
    <div className="shell">
      <div className="demo-bar">
        <span>You’re viewing a demo with sample data.</span>
        <Link href="/sign-up">Track your own channel →</Link>
      </div>
      <header className="topbar">
        <div className="topbar-inner">
          <Link href="/" className="brand" aria-label="Tally home">
            <Logo /> <span className="brand-word">Tally</span>
          </Link>
          <div className="topbar-right">
            <ThemeToggle />
            <SessionCta />
          </div>
        </div>
      </header>
      <main id="main" className="main">
        <DemoDashboard />
        <SiteFooter />
      </main>
    </div>
  );
}
