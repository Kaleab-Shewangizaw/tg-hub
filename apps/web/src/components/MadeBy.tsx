import { CREATOR_NAME, creatorUrl } from '@/server/creator';

/**
 * Credit to the person who built Tally: the Kal_X mark (three blades, one in
 * ember) and a link to their site, which admins set in Admin → Overview.
 * Shown on the landing page, in Settings, and on the privacy and terms pages.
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

/** "Kaleab [Kal_X]", linking to their site, for running text. */
export async function CreatorName() {
  const url = await creatorUrl();
  return (
    <a href={url} target="_blank" rel="noopener" className="creator-link">
      {CREATOR_NAME}
    </a>
  );
}

/** Their site's address as a link (e.g. "kal-x.vercel.app"). */
export async function CreatorSite() {
  const url = await creatorUrl();
  return (
    <a href={url} target="_blank" rel="noopener">
      {url.replace(/^https?:\/\//, '')}
    </a>
  );
}
