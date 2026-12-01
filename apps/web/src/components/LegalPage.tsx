import Link from 'next/link';
import { CREATOR, MadeBy } from './MadeBy';

export interface LegalSection {
  id: string;
  title: string;
  body: React.ReactNode;
}

/** A policy page: title, a plain-language summary, then numbered sections with a contents list. */
export function LegalPage({ title, updated, summary, sections, other }: { title: string; updated: string; summary: string[]; sections: LegalSection[]; other: { href: string; label: string } }) {
  return (
    <article className="legal">
      <header className="legal-head">
        <p className="legal-kicker">Tally</p>
        <h1>{title}</h1>
        <p className="legal-updated">Last updated {updated}</p>
      </header>

      <section className="legal-summary" aria-labelledby="legal-short">
        <h2 id="legal-short">The short version</h2>
        <ul>
          {summary.map((s) => (
            <li key={s}>{s}</li>
          ))}
        </ul>
      </section>

      <div className="legal-layout">
        <nav className="legal-toc" aria-label="Contents">
          <p>Contents</p>
          <ol>
            {sections.map((s) => (
              <li key={s.id}>
                <a href={`#${s.id}`}>{s.title}</a>
              </li>
            ))}
          </ol>
        </nav>

        <div className="legal-body">
          {sections.map((s, i) => (
            <section key={s.id} id={s.id} aria-labelledby={`${s.id}-h`}>
              <h2 id={`${s.id}-h`}>
                <span className="legal-num mono">{String(i + 1).padStart(2, '0')}</span> {s.title}
              </h2>
              {s.body}
            </section>
          ))}
          <div className="legal-credit">
            <MadeBy />
          </div>
          <p className="legal-foot">
            Questions? Reach {CREATOR.name}, who runs Tally, through{' '}
            <a href={CREATOR.url} target="_blank" rel="noopener">
              {CREATOR.url.replace(/^https:\/\//, '')}
            </a>
            . See also the <Link href={other.href}>{other.label}</Link>.
          </p>
        </div>
      </div>
    </article>
  );
}
