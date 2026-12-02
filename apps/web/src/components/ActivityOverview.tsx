import type { ActivityOverview as Overview } from '@emberly/core';

/**
 * The mix of posts, drawn like GitHub's "Activity overview": four axes from
 * the centre with each share at its end, and a shape joining them. Written
 * posts on the left, media on top, polls and live streams on the right,
 * forwards at the bottom.
 */

const AXES = [
  { key: 'media', label: 'Media', dx: 0, dy: -1 },
  { key: 'polls', label: 'Polls & live', dx: 1, dy: 0 },
  { key: 'forwards', label: 'Forwarded', dx: 0, dy: 1 },
  { key: 'written', label: 'Written', dx: -1, dy: 0 },
] as const;

const R = 70; // axis length
const C = 110; // centre

export function ActivityOverview({ overview }: { overview: Overview }) {
  const total = overview.total;
  const share = (k: (typeof AXES)[number]['key']) => (total ? overview[k] / total : 0);
  const pct = (k: (typeof AXES)[number]['key']) => Math.round(share(k) * 100);
  // Scaled so the largest share reaches the end of its axis (the labels give the real %),
  // with a small minimum so a tiny but non-zero share still shows.
  const top = Math.max(...AXES.map((a) => share(a.key)), 0.01);
  const reach = (k: (typeof AXES)[number]['key']) => (overview[k] ? Math.max(0.08, share(k) / top) * R : 0);
  const points = AXES.map((a) => `${C + a.dx * reach(a.key)},${C + a.dy * reach(a.key)}`).join(' ');
  const summary = AXES.map((a) => `${a.label} ${pct(a.key)}%`).join(', ');

  return (
    <figure className="ov" aria-label={total ? `Activity overview: ${summary}` : 'Activity overview: no posts yet'}>
      <svg viewBox="0 0 220 220" className="ov-chart" role="img" aria-hidden>
        {AXES.map((a) => (
          <line key={a.key} x1={C} y1={C} x2={C + a.dx * R} y2={C + a.dy * R} className="ov-axis" />
        ))}
        {total ? (
          <>
            <polygon points={points} className="ov-shape" />
            {AXES.map((a) => (overview[a.key] ? <circle key={a.key} cx={C + a.dx * reach(a.key)} cy={C + a.dy * reach(a.key)} r={3.5} className="ov-dot" /> : null))}
          </>
        ) : null}
        {AXES.map((a) => {
          const x = C + a.dx * (R + 16);
          const y = C + a.dy * (R + 16);
          const anchor = a.dx < 0 ? 'end' : a.dx > 0 ? 'start' : 'middle';
          const base = a.dy < 0 ? y - 8 : a.dy > 0 ? y + 6 : y - 6;
          return (
            <g key={a.key} className={a.key === 'forwards' ? 'ov-label is-fwd' : 'ov-label'}>
              <text x={x} y={base} textAnchor={anchor} className="ov-pct">
                {pct(a.key)}%
              </text>
              <text x={x} y={base + 14} textAnchor={anchor} className="ov-name">
                {a.label}
              </text>
            </g>
          );
        })}
      </svg>
      <figcaption className="ov-legend">
        {AXES.map((a) =>
          a.key === 'polls' ? (
            <span key={a.key}>
              <b>{(overview.polls - overview.live).toLocaleString('en-US')}</b> {overview.polls - overview.live === 1 ? 'poll' : 'polls'} · <b>{overview.live.toLocaleString('en-US')}</b> live
            </span>
          ) : (
            <span key={a.key} className={a.key === 'forwards' ? 'is-fwd' : undefined}>
              <b>{overview[a.key].toLocaleString('en-US')}</b> {a.label.toLowerCase()}
            </span>
          ),
        )}
      </figcaption>
    </figure>
  );
}
