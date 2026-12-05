'use client';

import { slice, useScrollProgress } from './motion';

/**
 * "How it works" as you scroll: the stage stays put while the three steps
 * take turns. Each step has its own small scene driven by its slice of the
 * scroll, so scrolling back plays it in reverse.
 */

const STEPS = [
  { title: 'Connect your channel', body: 'Paste a short code into your channel’s description. No bot, no admin rights.' },
  { title: 'Keep posting', body: 'Each post fills in its day. Busier days get darker. Reaction counts are recorded too.' },
  { title: 'Look back', body: 'Your dashboard shows the year, your weekly goal and any streak you’re on.' },
];

const WEEK = [2, 0, 3, 1, 0, 2, 4];

export function ScrollSteps({ recent }: { recent: number[] }) {
  const [ref, p] = useScrollProgress<HTMLElement>();
  const parts = STEPS.map((_, i) => slice(p, i / STEPS.length, (i + 1) / STEPS.length));
  const active = Math.min(STEPS.length - 1, Math.floor(p * STEPS.length));
  const [t1, t2, t3] = parts as [number, number, number];

  const posted = Math.min(WEEK.length, Math.floor(t2 * (WEEK.length + 0.99)));
  const cols = recent.length / 7;
  const weeksShown = Math.round(t3 * cols);
  const streak = Math.round(t3 * cols);

  return (
    <section ref={ref} className="ss" aria-label="How it works">
      <div className="ss-stage container">
        <div className="ss-copy">
          <h2>How it works</h2>
          <ol className="ss-steps">
            {STEPS.map((s, i) => (
              <li key={s.title} className={i === active ? 'is-on' : i < active ? 'is-done' : ''}>
                <span className="ss-n mono">{i + 1}</span>
                <div>
                  <h3>{s.title}</h3>
                  <p>{s.body}</p>
                  <span className="ss-bar" style={{ transform: `scaleX(${parts[i]})` }} />
                </div>
              </li>
            ))}
          </ol>
        </div>

        <div className="ss-scene" aria-hidden>
          {/* 1. The code goes into the channel's description. */}
          <div className={`ss-card ${active === 0 ? 'is-on' : ''}`}>
            <p className="ss-card-title">Field Notes · Description</p>
            <div className="ss-row">
              <span className="ss-ava">F</span>
              <span>
                <strong>Field Notes</strong>
                <span>Notes from the field, every day.</span>
              </span>
            </div>
            <div className={`ss-row ss-bot ${t1 > 0.3 ? 'is-in' : ''}`}>
              <span className="ss-ava is-bot">T</span>
              <span>
                <strong className="mono">tally-3f9a1c7b2e</strong>
                <span>Code pasted</span>
              </span>
            </div>
            <span className={`ss-status ${t1 > 0.65 ? 'is-on' : ''}`}>{t1 > 0.65 ? 'Tracking' : 'Not tracking yet'}</span>
          </div>

          {/* 2. Posts fill this week's squares. */}
          <div className={`ss-card ${active === 1 ? 'is-on' : ''}`}>
            <p className="ss-card-title">This week</p>
            <div className="ss-week">
              {WEEK.map((lv, i) => (
                <span key={i} className={`ss-day ${i < posted ? `lv${lv} is-in` : ''}`}>
                  <span className="mono">{'MTWTFSS'[i]}</span>
                </span>
              ))}
            </div>
            <p className="ss-big mono">
              {WEEK.slice(0, posted).reduce((n, lv) => n + (lv ? 1 : 0), 0)}
              <span> days posted</span>
            </p>
          </div>

          {/* 3. Weeks stack up into a streak. */}
          <div className={`ss-card ${active === 2 ? 'is-on' : ''}`}>
            <p className="ss-card-title">Last {cols} weeks</p>
            <div className="ss-grid" style={{ ['--cols' as string]: cols }}>
              {recent.map((lv, i) => (
                <span key={i} className={`yg-cell lv${lv} ${Math.floor(i / 7) < weeksShown ? 'is-in' : ''}`} />
              ))}
            </div>
            <p className="ss-big mono">
              {streak}
              <span> week streak</span>
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}
