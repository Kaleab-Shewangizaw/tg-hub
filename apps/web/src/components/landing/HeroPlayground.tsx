'use client';

import { useCallback, useEffect, useState } from 'react';
import { useReducedMotion } from './motion';

/**
 * The hero: a small Telegram channel you can post to. Each post lights the
 * next square of this week's column and throws a few squares in the air.
 * Hitting the weekly goal bumps the streak. It plays by itself until the
 * visitor presses Post, then it's theirs.
 */

const POSTS = ['Morning light over the river', 'Three things I learned this week', 'New episode is out', 'Behind the scenes, part 2', 'A short one today', 'Your questions, answered', 'Sunday notes'];
const REACTS = ['🔥', '👍', '❤️', '👏', '🎉', '🤩', '😂'];
const GOAL = 4;
const DAYS = 7;
const START_STREAK = 12;

type Bit = { dx: number; dy: number; r: number; lv: number };
type Sent = { id: number; text: string; react: string; n: number };

function burst(n: number, spread: number): Bit[] {
  return Array.from({ length: n }, () => {
    const a = Math.random() * Math.PI * 2;
    const d = spread * (0.5 + Math.random() * 0.7);
    return { dx: Math.cos(a) * d, dy: Math.sin(a) * d - spread * 0.4, r: Math.random() * 360 - 180, lv: 2 + Math.floor(Math.random() * 3) };
  });
}

export function HeroPlayground({ history }: { history: number[] }) {
  const reduced = useReducedMotion();
  const [sent, setSent] = useState<Sent[]>([]);
  const [streak, setStreak] = useState(START_STREAK);
  const [bits, setBits] = useState<{ key: number; at: number; list: Bit[] } | null>(null);
  const [touched, setTouched] = useState(false);
  const [seq, setSeq] = useState(0);

  const count = sent.length;
  const full = count >= DAYS;

  const post = useCallback(() => {
    if (full) {
      setSent([]);
      setBits(null);
      return;
    }
    const n = count + 1;
    const big = n === GOAL;
    if (big) setStreak((s) => s + 1);
    setBits({ key: seq, at: count, list: burst(big ? 22 : 9, big ? 120 : 56) });
    setSent([...sent, { id: seq, text: POSTS[seq % POSTS.length]!, react: REACTS[seq % REACTS.length]!, n: 12 + ((seq * 17) % 50) }]);
    setSeq(seq + 1);
  }, [full, count, seq, sent]);

  // Autoplay until the visitor takes over. Restart the week after a short rest.
  useEffect(() => {
    if (touched || reduced) return;
    const t = window.setTimeout(post, full ? 2600 : count === 0 ? 900 : 1700);
    return () => window.clearTimeout(t);
  }, [touched, reduced, count, full, post]);

  const onPost = () => {
    setTouched(true);
    post();
  };

  const visible = sent.slice(-2);
  const goalMet = count >= GOAL;
  const lastCol = history.length;

  return (
    <div className="pg-wrap">
      <span className={`pg-sticker pg-streak ${goalMet ? 'is-hot' : ''}`} aria-live="polite">
        <b key={streak}>{streak}</b> week streak
      </span>
      <span className="pg-sticker pg-hint" aria-hidden hidden={touched}>
        try it ↓
      </span>

      <div className="pg">
        <div className="pg-top">
          <span className="pg-avatar" aria-hidden>
            F
          </span>
          <span className="pg-name">
            <strong>Field Notes</strong>
            <span>1,240 subscribers</span>
          </span>
          <span className="pg-goal" aria-label={`${Math.min(count, GOAL)} of ${GOAL} posts this week`}>
            {Array.from({ length: GOAL }, (_, i) => (
              <i key={i} className={i < count ? 'on' : ''} />
            ))}
          </span>
        </div>

        <div className="pg-feed" aria-hidden>
          {visible.length === 0 ? <p className="pg-empty">New week. Nothing posted yet.</p> : null}
          {visible.map((p) => (
            <div key={p.id} className="pg-post">
              <p>{p.text}</p>
              <span className="pg-react">
                {p.react} {p.n}
              </span>
            </div>
          ))}
          {goalMet ? (
            <p key={`goal-${streak}`} className="pg-toast">
              Weekly goal met
            </p>
          ) : null}
        </div>

        <div className="pg-grid" aria-hidden>
          {history.map((lv, i) => (
            <span key={i} className={`pg-cell lv${lv}`} />
          ))}
          {Array.from({ length: DAYS }, (_, d) => {
            const on = d < count;
            const isNew = on && d === count - 1;
            return (
              <span key={`w${d}`} className={`pg-cell ${on ? 'lv3 is-mine' : 'is-slot'} ${isNew ? 'is-new' : ''}`} style={{ gridRow: d + 1, gridColumn: lastCol / DAYS + 1 }}>
                {bits && bits.at === d && isNew ? (
                  <span key={bits.key} className="pg-burst">
                    {bits.list.map((b, j) => (
                      <i key={j} className={`lv${b.lv}`} style={{ ['--dx' as string]: `${b.dx}px`, ['--dy' as string]: `${b.dy}px`, ['--r' as string]: `${b.r}deg` }} />
                    ))}
                  </span>
                ) : null}
              </span>
            );
          })}
        </div>

        <div className="pg-compose">
          <span className="pg-input">{full ? 'Week done. Start another?' : POSTS[seq % POSTS.length]}</span>
          <button type="button" className="btn btn-accent btn-sm pg-send" onClick={onPost}>
            {full ? 'New week' : 'Post'}
          </button>
        </div>
      </div>
    </div>
  );
}
