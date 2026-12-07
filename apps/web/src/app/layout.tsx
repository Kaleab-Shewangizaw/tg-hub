import type { Metadata, Viewport } from 'next';
import { Suspense } from 'react';
import { Geist, Geist_Mono } from 'next/font/google';
import { NavHistory } from '@/components/BackButton';
import './globals.css';
import '../styles/app.css';
import '../styles/channel.css';
import '../styles/site.css';

const geist = Geist({ subsets: ['latin'], variable: '--font-geist' });
const geistMono = Geist_Mono({ subsets: ['latin'], variable: '--font-geist-mono' });

export const metadata: Metadata = {
  // Absolute URLs for link previews (og:image, og:url) are built from APP_URL.
  metadataBase: new URL(process.env.APP_URL?.trim() || 'http://localhost:3000'),
  applicationName: 'Tally',
  openGraph: { siteName: 'Tally', type: 'website' },
  twitter: { card: 'summary_large_image' },
  title: { default: 'Tally · Streaks and stats for your Telegram channel', template: '%s · Tally' },
  description: 'Tally tracks your Telegram channel: every post becomes a square on a calendar. Keep posting streaks on your own schedule, see views, reactions and forwards, and get a gentle reminder when you need one.',
};

export const viewport: Viewport = {
  themeColor: '#0b0b0c',
};

// Dark by default; applies a saved light/dark choice before first paint to avoid a flash.
const themeScript = `try{var t=localStorage.getItem('emberly-theme');document.documentElement.dataset.theme=t==='light'?'light':'dark'}catch(e){document.documentElement.dataset.theme='dark'}`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${geist.variable} ${geistMono.variable}`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body>
        <a className="skip-link" href="#main">
          Skip to content
        </a>
        {children}
        <Suspense fallback={null}>
          <NavHistory />
        </Suspense>
      </body>
    </html>
  );
}
