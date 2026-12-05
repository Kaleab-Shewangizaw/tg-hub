import { IconDownload } from './icons';

/** Where each recap card is, as recap page links and the cards' own shapes. */
export interface RecapCardLink {
  kind: string;
  label: string;
  width: number;
  height: number;
}

/** Every card at a readable size, each with its own download. */
export function RecapGallery({ base, year, cards }: { base: string; year: number; cards: RecapCardLink[] }) {
  return (
    <ul className="recap-gallery">
      {cards.map((c) => {
        const src = `${base}/card/${c.kind}?year=${year}`;
        return (
          <li key={c.kind} className={c.height / c.width > 1.5 ? 'is-tall' : undefined}>
            <a href={src} target="_blank" rel="noopener" className="recap-gallery-img" style={{ aspectRatio: `${c.width} / ${c.height}` }}>
              {/* eslint-disable-next-line @next/next/no-img-element -- a generated PNG; next/image would re-encode it */}
              <img src={src} alt={`${c.label}, ${year}`} loading="lazy" decoding="async" />
            </a>
            <div className="recap-gallery-foot">
              <span>{c.label}</span>
              <a href={`${src}&download=1`} download className="btn btn-sm btn-accent">
                <IconDownload size={14} /> Download
              </a>
            </div>
          </li>
        );
      })}
    </ul>
  );
}
