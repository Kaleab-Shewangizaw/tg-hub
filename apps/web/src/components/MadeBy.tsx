import { CREATOR_NAME, contactUrl, creatorUrl } from '@/server/creator';

/**
 * Credit to the person who built Tally: the Kal_X mark (three blades, one in
 * ember). MadeBy (the landing page only) links to their site; elsewhere the
 * name is plain text, and only "contact … here" links go anywhere. Admins set
 * both links in Admin → Overview.
 */

const BLADE = 'M50,14 A36,36 0 0 1 86,50 C78,34 66,24 50,14 Z';

export function KalMark({ size = 20 }: { size?: number }) {
  return (
    <svg viewBox="0 0 100 100" width={size} height={size} aria-hidden className="kal-mark">
      <g transform="translate(50,50) scale(1.3) translate(-50,-50)">
        <path d={BLADE} fill="#D97E3A" />
        <path d={BLADE} fill="currentColor" transform="rotate(120,50,50)" />
        <path d={BLADE} fill="currentColor" transform="rotate(240,50,50)" />
      </g>
    </svg>
  );
}

export async function MadeBy({ className = '' }: { className?: string }) {
  const url = await creatorUrl();
  return (
    <a href={url} target="_blank" rel="noopener" className={`made-by ${className}`.trim()}>
      <KalMark />
      <span>
        Built by <strong>{CREATOR_NAME}</strong>
      </span>
    </a>
  );
}

/** The site footer's small credit on the far right: "Built by" and the Kal_X mark, linking to the Built by link. */
export async function BuiltBy() {
  const url = await creatorUrl();
  return (
    <a href={url} target="_blank" rel="noopener" className="site-foot-built" aria-label={`Built by ${CREATOR_NAME}`} title={CREATOR_NAME}>
      Built by <KalMark size={14} />
    </a>
  );
}

/** "Kaleab [Kal_X]" in running text, not a link; `mark` adds the Kal_X logo before it. */
export function CreatorName({ mark = false }: { mark?: boolean }) {
  return (
    <span className={mark ? 'creator-name has-mark' : 'creator-name'}>
      {mark ? <KalMark size={16} /> : null}
      {CREATOR_NAME}
    </span>
  );
}

/** The "here" in "contact … here": a link admins set (Admin → Overview → Contact link). */
export async function ContactLink({ children = 'here' }: { children?: React.ReactNode }) {
  const url = await contactUrl();
  return (
    <a href={url} target="_blank" rel="noopener" className="contact-link">
      {children}
    </a>
  );
}
