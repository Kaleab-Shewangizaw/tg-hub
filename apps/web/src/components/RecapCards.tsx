import { IconDownload } from './icons';

const CARDS = [
  { kind: 'story', label: 'Story', ratio: '9 / 16' },
  { kind: 'square', label: 'Square', ratio: '1 / 1' },
  { kind: 'top', label: 'Top post', ratio: '4 / 5' },
] as const;

/**
 * The channel's year as pictures to post, made on the server: no
 * screenshots. The previews sit in a closed <details>, so nothing is drawn
 * until someone opens it.
 */
export function RecapCards({ path, year, partial, hasTopPost }: { path: string; year: number; partial: boolean; hasTopPost: boolean }) {
  const cards = CARDS.filter((c) => c.kind !== 'top' || hasTopPost);
  return (
    <section className="repo-cards" aria-labelledby="ch-cards">
      <h2 id="ch-cards" className="repo-side-title">
        {year} recap cards
      </h2>
      <p className="faint small">
        {partial ? `The year so far` : `The whole year`} as pictures to post: a story, a square and the top post. No screenshots needed.
      </p>
      <details className="recap-cards">
        <summary className="btn btn-sm">Show cards</summary>
        <ul className="recap-cards-list">
          {cards.map((c) => {
            const src = `${path}/card/${c.kind}?year=${year}`;
            return (
              <li key={c.kind}>
                <a href={src} target="_blank" rel="noopener" className="recap-card-thumb" style={{ aspectRatio: c.ratio }}>
                  {/* eslint-disable-next-line @next/next/no-img-element -- a generated PNG; next/image would re-encode it */}
                  <img src={src} alt={`${c.label} card for ${year}`} loading="lazy" decoding="async" />
                </a>
                <a href={`${src}&download=1`} download className="btn btn-sm recap-card-dl">
                  <IconDownload size={14} /> {c.label}
                </a>
              </li>
            );
          })}
        </ul>
      </details>
    </section>
  );
}
