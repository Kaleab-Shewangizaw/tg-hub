import { IconTelegram } from './icons';

/**
 * A channel's picture: its Telegram photo when we have one, otherwise the
 * Telegram mark on a tinted tile. Rounded like Telegram shows channels.
 */
export function ChannelAvatar({ src, title, size = 36, className = '' }: { src: string | null | undefined; title: string; size?: number; className?: string }) {
  if (src) {
    // eslint-disable-next-line @next/next/no-img-element -- our own /media files, already sized; no optimizer needed
    return <img src={src} alt="" width={size} height={size} className={`channel-avatar ${className}`.trim()} style={{ width: size, height: size }} loading="lazy" title={title} />;
  }
  return (
    <span className={`channel-avatar is-empty ${className}`.trim()} style={{ width: size, height: size }} aria-hidden>
      <IconTelegram size={Math.round(size * 0.46)} />
    </span>
  );
}
