'use client';

import { MedalArt } from '@/components/MedalArt';
import { useScrollProgress } from './motion';

/**
 * Medals as you scroll: one post's reactions climb, and the Crowd Pleaser
 * medal is minted at 100, then re-struck in a new metal at each tier.
 */

const TIERS = [100, 200, 500, 1000];
const TOP = 1240;
const fmt = (n: number) => n.toLocaleString('en-US');

export function ScrollMedals() {
  const [ref, p] = useScrollProgress<HTMLElement>();
  // Ease in so the early tiers get room; leave a little rest at the end.
  const t = Math.min(1, p / 0.85);
  const reactions = Math.round(t * t * TOP);
  const tier = TIERS.filter((x) => reactions >= x).length;

  return (
    <section ref={ref} className="sm" aria-label="Medals">
      <div className="sm-stage container">
        <div className="sm-copy">
          <h2>Medals for real reactions</h2>
          <p>
            When one of your posts reaches 100 reactions, you earn Crowd Pleaser. Keep going and the metal changes: bronze at 200, silver at 500, gold at 1,000. There are medals for each kind of reaction and for stars, too.
          </p>
        </div>

        <div className="sm-scene" aria-hidden>
          <p className="sm-count mono">
            {fmt(reactions)}
            <span>reactions on one post</span>
          </p>
          <div className={`sm-coin ${tier ? '' : 'is-locked'}`}>
            <div key={tier} className="sm-strike">
              <MedalArt mark="100" tier={Math.max(1, tier)} size={200} />
            </div>
          </div>
          <p className="sm-name">{tier ? 'Crowd Pleaser' : 'Not earned yet'}</p>
          <ol className="sm-ladder">
            {TIERS.map((x, i) => (
              <li key={x} className={i < tier ? 'is-on' : ''}>
                <MedalArt mark="100" tier={i + 1} size={40} showTier={false} />
                <span className="mono">{fmt(x)}</span>
              </li>
            ))}
          </ol>
        </div>
      </div>
    </section>
  );
}
