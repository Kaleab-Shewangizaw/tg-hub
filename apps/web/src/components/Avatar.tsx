/** Initial on a soft colour picked from the handle, so each creator has their own. */
export function hueFor(seed: string): number {
  let h = 0;
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) % 360;
  return h;
}

export function Avatar({ name, seed, src = null, size = 40, className = '' }: { name: string; seed: string; src?: string | null; size?: number; className?: string }) {
  if (src) {
    // eslint-disable-next-line @next/next/no-img-element -- small, already-sized uploads served from /media
    return <img src={src} alt="" width={size} height={size} className={`avatar-u avatar-img ${className}`} style={{ width: size, height: size }} />;
  }
  return (
    <span
      className={`avatar-u ${className}`}
      style={{ ['--h' as string]: hueFor(seed), width: size, height: size, fontSize: Math.round(size * 0.4) }}
      aria-hidden
    >
      {name.trim()[0]?.toUpperCase() ?? '·'}
    </span>
  );
}
