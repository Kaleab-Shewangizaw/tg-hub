import type { Metadata } from 'next';
import Link from 'next/link';
import { connection } from 'next/server';
import { Suspense } from 'react';
import { buildDashboard, generateDemoData } from '@emberly/core';
import { IconArrow, Logo } from '@/components/icons';
import { HeroPlayground } from '@/components/landing/HeroPlayground';
import { ScrollMedals } from '@/components/landing/ScrollMedals';
import { ScrollSteps } from '@/components/landing/ScrollSteps';
import { ScrollYear } from '@/components/landing/ScrollYear';
import { MadeBy } from '@/components/MadeBy';
import { SessionCta } from '@/components/SessionCta';
import { ThemeToggle } from '@/components/ThemeToggle';
import { config } from '@/server/config';

// A fixed date keeps the landing page fully static.
const SAMPLE_NOW = '2026-10-29T16:00:00Z';

type Cell = { level: number; hidden: boolean };

function sample() {
  const demo = generateDemoData(SAMPLE_NOW, 'UTC');
  const m = buildDashboard({ posts: demo.posts, channels: [demo.channel], schedule: demo.schedule, now: SAMPLE_NOW });
  const weeks = m.grid.weeks;

  const toCells = (w: (typeof weeks)[number]): Cell[] => w.map((c) => ({ level: c.level, hidden: c.state === 'future' || c.state === 'untracked' }));

  // Scroll story: every day in order, with a running total and its month.
  let total = 0;
  const cells = weeks.flat();
  const year = {
    levels: cells.map((c) => (c.state === 'future' ? -1 : c.level)),
    cumulative: cells.map((c) => (total += c.count)),
    months: cells.map((c) => new Date(`${c.date}T12:00:00Z`).toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' })),
    cols: weeks.length,
  };

  // Hero: the 12 full weeks before this one; the playground fills this week.
  const history = weeks.slice(-13, -1).flatMap((w) => w.map((c) => (c.state === 'future' || c.state === 'untracked' ? 0 : c.level)));

  return { year, recent: weeks.slice(-20).map(toCells), history };
}

function Grid({ weeks }: { weeks: Cell[][] }) {
  return (
    <div className="yg" style={{ ['--cols' as string]: weeks.length }} aria-hidden>
      <div className="yg-cells">
        {weeks.flat().map((c, i) => (
          <span key={i} className={`yg-cell lv${c.level}${c.hidden ? ' is-off' : ''}`} />
        ))}
      </div>
    </div>
  );
}

// The share card comes from opengraph-image.tsx next to this page.
export const metadata: Metadata = { alternates: { canonical: '/' }, openGraph: { url: '/', siteName: 'Tally', type: 'website' } };

/**
 * What search engines read about the site: its name (for the result title)
 * and what the app does. Rendered per request, because the page itself is
 * built ahead of time and the site's address is only known when it runs.
 */
async function StructuredData() {
  await connection();
  const url = `${config.appUrl.replace(/\/$/, '')}/`;
  const description = 'Tally tracks your Telegram channel: every post becomes a square on a calendar, with posting streaks, views, reactions and forwards.';
  const data = [
    { '@context': 'https://schema.org', '@type': 'WebSite', name: 'Tally', url, description },
    { '@context': 'https://schema.org', '@type': 'WebApplication', name: 'Tally', url, description, applicationCategory: 'BusinessApplication', operatingSystem: 'Web', browserRequirements: 'Requires a modern web browser' },
  ];
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(data).replace(/</g, '\\u003c') }} />;
}

export default function Landing() {
  const s = sample();
  return (
    <div className="lp">
      <Suspense fallback={null}>
        <StructuredData />
      </Suspense>
      <header className="lp-nav container">
        <Link href="/" className="brand" aria-label="Tally home">
          <Logo /> Tally
        </Link>
        <div className="lp-nav-cta">
          <ThemeToggle />
          <SessionCta accent />
        </div>
      </header>

      <main id="main">
        <section className="container lp-hero">
          <div className="lp-hero-copy">
            <h1>
              Every post
              <br />
              gets a{' '}
              <span className="lp-nowrap">
                square<span className="lp-dot" aria-hidden />
              </span>
            </h1>
            <p className="lp-lede">Tally tracks your Telegram channel and turns each post into a square on a calendar. Fill a week, keep a streak, see your whole year.</p>
            <div className="lp-ctas">
              <Link href="/sign-up" className="btn btn-accent btn-lg">
                Start free <IconArrow size={16} />
              </Link>
              <Link href="/demo" className="btn btn-ghost btn-lg">
                Try the demo
              </Link>
            </div>
          </div>
          <HeroPlayground history={s.history} />
        </section>

        <ScrollYear {...s.year} />

        <ScrollSteps recent={s.history} />

        <section className="container lp-section lp-features">
          <article>
            <h2>Reminders that stay out of the way</h2>
            <p>If you’re behind on your weekly goal, the bot sends you a message. One a day at most, and never during your quiet hours.</p>
            <div className="lp-chat" aria-label="Example reminder">
              <div className="lp-profile-head lp-chat-head">
                <span className="lp-profile-avatar">T</span>
                <span>
                  <strong>Tally</strong>
                  <span className="faint small">bot</span>
                </span>
              </div>
              <p className="lp-bubble">You’re one post away from this week’s goal.</p>
              <p className="lp-bubble is-you">Thanks, posting tonight.</p>
            </div>
          </article>
          <article>
            <h2>A page you can share</h2>
            <p>Everyone gets a public profile with their calendar and channels. Follow other creators and keep an eye on the channels you like.</p>
            <div className="lp-profile" aria-label="Example profile">
              <div className="lp-profile-head">
                <span className="lp-profile-avatar">F</span>
                <span>
                  <strong>Field Notes</strong>
                  <span className="faint small">Last 20 weeks</span>
                </span>
              </div>
              <Grid weeks={s.recent} />
            </div>
          </article>
        </section>

        <ScrollMedals />

        <section className="container lp-section">
          <h2>More in Tally</h2>
          <div className="lp-more">
            <article>
              <div className="lp-more-art lp-more-break" aria-hidden>
                {[3, 2, 0, 0, 0, 2, 4].map((lv, i) => (
                  <span key={i} className={`yg-cell lv${lv}${i >= 2 && i <= 4 ? ' is-break' : ''}`} />
                ))}
              </div>
              <h3>Breaks</h3>
              <p>Going on holiday? Plan a break and those days never count against your streak.</p>
            </article>
            <article>
              <div className="lp-more-art" aria-hidden>
                <span className="lp-chip">★ Star</span>
                <span className="lp-chip is-on">Following</span>
              </div>
              <h3>Explore</h3>
              <p>Find other Telegram creators, follow them and star the channels you like.</p>
            </article>
            <article>
              <div className="lp-more-art" aria-hidden>
                <span className="lp-file mono">result.json</span>
              </div>
              <h3>Bring your history</h3>
              <p>Import a Telegram Desktop export to fill in the posts from before the bot joined.</p>
            </article>
          </div>
        </section>

        <section className="container lp-section">
          <div className="lp-note">
            <h2>What Tally can and can’t see</h2>
            <p>
              Telegram gives bots new posts and reaction totals as they happen. Older posts, views and forwards come from fetching your channel’s history, so views and forwards are as fresh as the last fetch. Anything Telegram doesn’t
              share, Tally shows as unavailable instead of guessing.
            </p>
          </div>
        </section>

        <section className="container lp-section lp-end">
          <h2>Start tracking your channel</h2>
          <p>It’s free. You’ll need a Telegram channel you manage.</p>
          <Link href="/sign-up" className="btn btn-accent btn-lg">
            Create an account <IconArrow size={16} />
          </Link>
        </section>
      </main>

      <footer className="lp-foot container">
        <span className="brand">
          <Logo /> Tally
        </span>
        <span className="lp-foot-links faint small">
          Not affiliated with Telegram. <Link href="/privacy">Privacy</Link> <Link href="/terms">Terms</Link>
        </span>
        <MadeBy />
      </footer>
    </div>
  );
}
