import Link from 'next/link';
import { IconArrow, IconDownload } from './icons';

/** Where each recap card is, as recap page links and the cards' own shapes. */
export interface RecapCardLink {
  kind: string;
  label: string;
  width: number;
  height: number;
}

/**
 * The way into a year's recap: a bright banner, loud on purpose, on the
 * channel page and the owner's dashboard. `others` adds the person's other
 * channels as smaller links.
 */
export function RecapBanner({
  year,
  partial,
  title,
  href,
  mine,
  others = [],
}: {
  year: number;
  partial: boolean;
  /** Whose recap it is, for visitors ("Pod's 2026 recap"). */
  title: string;
  href: string;
  mine: boolean;
  others?: { title: string; href: string }[];
}) {
  return (
    <section className="recap-banner rise" aria-label={`${year} recap`}>
      <span className="recap-banner-art" aria-hidden>
        {/* eslint-disable-next-line @next/next/no-img-element -- bundled 72px emoji */}
        <img src="/emoji/1f389.png" alt="" width={56} height={56} />
      </span>
      <div className="recap-banner-text">
        <p className="recap-banner-eyebrow">{partial ? `${year} so far` : `${year} is a wrap`}</p>
        <h2>{mine ? `Your ${year} recap is here` : `${title}’s ${year} recap`}</h2>
        <p>The year as cards to post: grid, months, reactions, medals and the top post. Ready to download.</p>
        {others.length ? (
          <p className="recap-banner-others">
            Also:{' '}
            {others.map((o, i) => (
              <span key={o.href}>
                {i > 0 ? ', ' : null}
                <Link href={o.href}>{o.title}</Link>
              </span>
            ))}
          </p>
        ) : null}
      </div>
      <Link href={href} className="recap-banner-cta">
        {mine ? 'See my recap' : 'See the recap'} <IconArrow size={16} />
      </Link>
    </section>
  );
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
