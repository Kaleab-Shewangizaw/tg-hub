import type { MetricValue } from '@emberly/core';
import { IconEye, IconForward, IconHeart } from './icons';

/** 950 → "950", 1,520 → "1.5k", 48,200 → "48k", 1,250,000 → "1.3M". */
export function compactCount(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(n >= 10_000_000 ? 0 : 1).replace(/\.0$/, '')}M`;
  if (n >= 10_000) return `${Math.round(n / 1000)}k`;
  if (n >= 1000) return `${(n / 1000).toFixed(1).replace(/\.0$/, '')}k`;
  return String(n);
}

/**
 * Views, forwards and reactions for a post row. Each shows only when it was
 * recorded: views and forwards come from history fetches and the background
 * refresh, reactions from the bot as they happen.
 */
export function PostStats({ views, forwards, reactions, empty = null }: { views: MetricValue | null | undefined; forwards: MetricValue | null | undefined; reactions: number | null | undefined; empty?: React.ReactNode }) {
  const parts = [
    views ? { key: 'views', icon: <IconEye size={13} />, n: views.value, label: 'views' } : null,
    forwards ? { key: 'forwards', icon: <IconForward size={13} />, n: forwards.value, label: 'forwards' } : null,
    reactions != null ? { key: 'reactions', icon: <IconHeart size={13} />, n: reactions, label: 'reactions' } : null,
  ].filter((p) => p != null);
  if (parts.length === 0) return empty != null ? <span className="post-stats is-none">{empty}</span> : null;
  return (
    <span className="post-stats" aria-label={parts.map((p) => `${p.n.toLocaleString('en-US')} ${p.label}`).join(', ')}>
      {parts.map((p) => (
        <span key={p.key} className="post-stat" title={`${p.n.toLocaleString('en-US')} ${p.label}`} aria-hidden>
          {p.icon} {compactCount(p.n)}
        </span>
      ))}
    </span>
  );
}
