import type { Metadata } from 'next';
import { SiteShell } from '@/components/SiteShell';

// Signed-in pages: nothing here for search engines.
export const metadata: Metadata = { robots: { index: false, follow: false } };

export default function AppLayout({ children }: { children: React.ReactNode }) {
  return <SiteShell>{children}</SiteShell>;
}
