/**
 * A reaction drawn the same way everywhere: Telegram's reaction emoji from
 * one bundled set (Microsoft's Fluent Emoji 3D, MIT, in public/emoji) rather
 * than whatever emoji font the device has, so ❤ matches 🔥 and 👍; plus ⭐
 * and ✨, which stand for paid and custom-emoji reactions, and the emoji on
 * medal coins. Anything else falls back to text.
 */

/** The emoji that have a picture (Telegram's reactions and the medal faces), by code points without U+FE0F. */
const BUNDLED = new Set(
  (
    '1f192 1f31a 1f32d 1f34c 1f353 1f37e 1f383 1f384 1f385 1f389 1f3c6 1f433 1f440 1f44c 1f44d 1f44e 1f44f 1f468-200d-1f4bb ' +
    '1f47b 1f47e 1f485 1f48a 1f48b 1f494 1f498 1f4a9 1f4af 1f525 1f54a 1f595 1f5ff 1f601 1f607 1f608 1f60d 1f60e 1f610 1f618 ' +
    '1f621 1f622 1f628 1f62d 1f631 1f634 1f648 1f649 1f64a 1f64f 1f913 1f914 1f917 1f91d 1f921 1f923 1f928 1f929 1f92a 1f92c ' +
    '1f92e 1f92f 1f937 1f937-200d-2640 1f937-200d-2642 1f970 1f971 1f974 1f984 1fae1 2603 26a1 270d 2764 2764-200d-1f525 2728 2b50 ' +
    // Medal faces that aren't reactions: 📣 🌍 🔁 😂 🌟.
    '1f4e3 1f30d 1f501 1f602 1f31f'
  ).split(' '),
);

/** The picture for this emoji, or null when it isn't one of the bundled reactions. */
export function emojiSrc(label: string): string | null {
  const key = [...label]
    .map((c) => c.codePointAt(0)!)
    .filter((cp) => cp !== 0xfe0f)
    .map((cp) => cp.toString(16))
    .join('-');
  return BUNDLED.has(key) ? `/emoji/${key}.png` : null;
}

/**
 * Text with emoji presentation: Telegram sends some reactions (❤, ☃, ✍) as
 * bare symbols that browsers draw as black text glyphs.
 */
export function asEmoji(label: string): string {
  const chars = [...label];
  return chars.length === 1 && chars[0]!.codePointAt(0)! < 0x2c00 ? `${label}️` : label;
}

export function ReactionEmoji({ label, size = 18, className }: { label: string; size?: number; className?: string }) {
  const src = emojiSrc(label);
  if (!src) return <span className={`remoji is-text ${className ?? ''}`}>{asEmoji(label)}</span>;
  return (
    // eslint-disable-next-line @next/next/no-img-element -- a 72px bundled picture; next/image adds nothing here
    <img className={`remoji ${className ?? ''}`} src={src} alt={asEmoji(label)} title={asEmoji(label)} width={size} height={size} draggable={false} decoding="async" />
  );
}
