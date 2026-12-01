import Link from 'next/link';

/** The footer under every page of the app and the public pages. */
export function SiteFooter() {
  return (
    <footer className="site-foot">
      <span className="site-foot-links">
        <span>Tally · Not affiliated with Telegram</span>
        <Link href="/privacy">Privacy</Link>
        <Link href="/terms">Terms</Link>
      </span>
    </footer>
  );
}
