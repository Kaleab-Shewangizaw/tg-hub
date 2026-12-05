import type { MetadataRoute } from 'next';

/** /manifest.webmanifest: name, colours and icons for "Add to Home Screen". */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'Tally',
    short_name: 'Tally',
    description: 'Streaks, stats and reactions for your Telegram channel.',
    start_url: '/dashboard',
    display: 'standalone',
    background_color: '#0b0b0c',
    theme_color: '#0b0b0c',
    icons: [
      { src: '/icon.svg', sizes: 'any', type: 'image/svg+xml' },
      { src: '/apple-icon.png', sizes: '180x180', type: 'image/png' },
    ],
  };
}
