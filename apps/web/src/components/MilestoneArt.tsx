import { useId } from 'react';
import type { DayMilestone } from '@emberly/core';

/**
 * Wide illustrations for grid milestones, like the rocket GitHub draws for the
 * day you joined. Drawn in a 320×120 box and scaled to fit the card whole,
 * never cropped (the card's sky gradient fills any room around it); the
 * colours come from CSS (--ms-sky, --ms-1, --ms-2, --ms-3) so each kind and
 * theme can tint them. `photoUrl` is the channel's picture, shown in the
 * "connected" scene instead of a paper plane when there is one; `pictureUrl`
 * is the picture a "photo" milestone put up, read live from Telegram.
 */
export function MilestoneArt({ kind, photoUrl = null, pictureUrl = null, removed = false }: { kind: DayMilestone['kind']; photoUrl?: string | null; pictureUrl?: string | null; removed?: boolean }) {
  return (
    <div className={`ms-art is-${kind}`} aria-hidden>
      <svg viewBox="0 0 320 120" preserveAspectRatio="xMidYMid meet">
        {/* Sets the drawing's size; the sky itself is the frame's background. */}
        <rect width="320" height="120" className="ms-sky" />
        <Stars />
        {kind === 'joined' ? (
          <Rocket />
        ) : kind === 'connected' ? (
          <LinkScene photoUrl={photoUrl} />
        ) : kind === 'live' ? (
          <OnAir />
        ) : kind === 'photo' ? (
          <NewPhoto pictureUrl={pictureUrl} removed={removed} />
        ) : kind === 'renamed' ? (
          <NameTag />
        ) : (
          <Tower />
        )}
      </svg>
    </div>
  );
}

const STARS: [number, number, number][] = [
  [22, 18, 1.2], [58, 40, 0.9], [96, 14, 1.4], [140, 30, 0.8], [182, 12, 1.1], [214, 44, 0.9],
  [252, 20, 1.3], [292, 36, 1], [306, 90, 0.8], [36, 86, 0.9], [270, 70, 0.7], [120, 96, 0.7],
  // Past the edges, for cards wider than the drawing.
  [-30, 24, 1.1], [-80, 60, 0.9], [-140, 16, 1.2], [-190, 84, 0.8], [-110, 104, 0.7],
  [350, 22, 1.2], [400, 64, 0.9], [450, 18, 1.1], [500, 90, 0.8], [372, 100, 0.7],
];

function Stars() {
  return (
    <g className="ms-stars">
      {STARS.map(([x, y, r]) => (
        <circle key={`${x}:${y}`} cx={x} cy={y} r={r} />
      ))}
      <path d="M262 50l1.6 4 4 1.6-4 1.6-1.6 4-1.6-4-4-1.6 4-1.6Z" className="ms-twinkle" />
      <path d="M48 56l1.2 3 3 1.2-3 1.2-1.2 3-1.2-3-3-1.2 3-1.2Z" className="ms-twinkle" />
    </g>
  );
}

/** Joined Tally: a rocket climbing away, smoke billowing below. */
function Rocket() {
  return (
    <g>
      {/* Smoke where it lifted off. */}
      <g className="ms-smoke">
        <circle cx="84" cy="112" r="16" />
        <circle cx="108" cy="116" r="13" />
        <circle cx="62" cy="116" r="12" />
        <circle cx="126" cy="104" r="9" />
        <circle cx="100" cy="98" r="8" />
      </g>
      {/* Trail. */}
      <path d="M112 96 C 132 80, 146 72, 162 64" className="ms-trail" />
      <g transform="translate(186 50) rotate(45)">
        {/* Flame. */}
        <path d="M-7 26 C -7 38, 0 48, 0 52 C 0 48, 7 38, 7 26 Z" className="ms-flame-outer" />
        <path d="M-4 26 C -4 34, 0 40, 0 44 C 0 40, 4 34, 4 26 Z" className="ms-flame-inner" />
        {/* Fins. */}
        <path d="M-10 12 L -20 28 L -10 24 Z" className="ms-c2" />
        <path d="M10 12 L 20 28 L 10 24 Z" className="ms-c2" />
        {/* Body. */}
        <path d="M0 -30 C 12 -18, 13 4, 10 26 L -10 26 C -13 4, -12 -18, 0 -30 Z" className="ms-body" />
        <path d="M0 -30 C 6 -24, 9 -16, 10 -10 L -10 -10 C -9 -16, -6 -24, 0 -30 Z" className="ms-c1" />
        <rect x="-10" y="20" width="20" height="6" rx="1" className="ms-c2" />
        {/* Window. */}
        <circle cx="0" cy="2" r="6" className="ms-window-rim" />
        <circle cx="0" cy="2" r="4" className="ms-window" />
        <path d="M-2 0 a3 3 0 0 1 3 -2" className="ms-glint" />
      </g>
    </g>
  );
}

/** Connected a channel: Telegram and Tally, joined by a glowing link. */
function LinkScene({ photoUrl }: { photoUrl: string | null }) {
  const clip = `ms-photo-${useId().replace(/:/g, '')}`;
  return (
    <g>
      <path d="M104 72 C 140 30, 180 30, 216 72" className="ms-beam-glow" />
      <path d="M104 72 C 140 30, 180 30, 216 72" className="ms-beam" />
      {/* The channel: its photo in a bubble, or a paper plane without one. */}
      <g transform="translate(82 78)">
        <circle r="28" className="ms-ring" />
        {photoUrl ? (
          <>
            <clipPath id={clip}>
              <circle r="22" />
            </clipPath>
            <circle r="22" className="ms-c1" />
            <image href={photoUrl} x="-22" y="-22" width="44" height="44" clipPath={`url(#${clip})`} preserveAspectRatio="xMidYMid slice" />
          </>
        ) : (
          <>
            <circle r="22" className="ms-c1" />
            <path d="M-10 0 L 11 -9 L 5 11 L 0 4 Z" className="ms-plane" />
            <path d="M0 4 L 11 -9" className="ms-plane-fold" />
          </>
        )}
      </g>
      {/* Tally: a tile with one lit day. */}
      <g transform="translate(238 78)">
        <circle r="28" className="ms-ring" />
        <rect x="-20" y="-20" width="40" height="40" rx="10" className="ms-c2" />
        <rect x="4" y="4" width="10" height="10" rx="2.5" className="ms-lit" />
      </g>
      {/* The spark where they meet. */}
      <g transform="translate(160 40)">
        <circle r="9" className="ms-spark-glow" />
        <path d="M0 -8 L 2.4 -2.4 L 8 0 L 2.4 2.4 L 0 8 L -2.4 2.4 L -8 0 L -2.4 -2.4 Z" className="ms-spark" />
      </g>
    </g>
  );
}

/** Created the channel: a broadcast tower sending out its first signal at sunrise. */
function Tower() {
  return (
    <g>
      <circle cx="250" cy="104" r="34" className="ms-sun" />
      <path d="M-400 100 L 0 104 C 60 92, 110 92, 160 100 C 210 108, 270 98, 320 94 L 720 92 L 720 400 L -400 400 Z" className="ms-hill" />
      {/* Waves. */}
      <g className="ms-waves">
        <path d="M134 34 a 22 22 0 0 0 0 28" />
        <path d="M186 34 a 22 22 0 0 1 0 28" />
        <path d="M122 24 a 36 36 0 0 0 0 48" />
        <path d="M198 24 a 36 36 0 0 1 0 48" />
        <path d="M110 14 a 50 50 0 0 0 0 68" />
        <path d="M210 14 a 50 50 0 0 1 0 68" />
      </g>
      {/* Tower. */}
      <g className="ms-tower">
        <path d="M160 52 L 142 104 M160 52 L 178 104 M148 86 L 172 86 M152 72 L 168 72 M146 92 L 170 76 M150 76 L 174 92" />
      </g>
      <circle cx="160" cy="48" r="7" className="ms-c1" />
      <circle cx="160" cy="48" r="3" className="ms-lit" />
    </g>
  );
}

/** Went live: a microphone on stage under the lights, its red recording light glowing. */
function OnAir() {
  return (
    <g>
      {/* Stage lights. */}
      <path d="M70 0 L 170 200 L 103 200 Z" className="ms-beam-light" />
      <path d="M250 0 L 150 200 L 217 200 Z" className="ms-beam-light" />
      {/* Sound, rising on both sides. */}
      <g className="ms-bars">
        <rect x="104" y="70" width="6" height="22" rx="3" />
        <rect x="114" y="58" width="6" height="34" rx="3" />
        <rect x="124" y="66" width="6" height="26" rx="3" />
        <rect x="190" y="66" width="6" height="26" rx="3" />
        <rect x="200" y="58" width="6" height="34" rx="3" />
        <rect x="210" y="70" width="6" height="22" rx="3" />
      </g>
      {/* Microphone on its stand. */}
      <g transform="translate(160 0)">
        <path d="M0 92 V 108 M-14 110 H 14" className="ms-stand" />
        <path d="M-15 62 a 15 15 0 0 0 30 0" className="ms-stand" />
        <rect x="-10" y="38" width="20" height="36" rx="10" className="ms-mic" />
        <path d="M-10 50 H 10 M-10 57 H 10 M-10 64 H 10" className="ms-grille" />
      </g>
      {/* The recording light. */}
      <g transform="translate(160 24)">
        <circle r="11" className="ms-onair-glow" />
        <circle r="6" className="ms-onair" />
      </g>
    </g>
  );
}

/**
 * A new photo: the old picture slides away behind the new one (the real one
 * when it can be read; a drawn face shows until it loads, or if it can't), a
 * sparkle on its corner. Removed: an empty frame where the picture was.
 */
function NewPhoto({ pictureUrl, removed }: { pictureUrl: string | null; removed: boolean }) {
  const clip = `ms-pic-${useId().replace(/:/g, '')}`;
  if (removed) {
    return (
      <g>
        <g transform="translate(132 64) rotate(-12)" className="ms-old">
          <rect x="-34" y="-34" width="68" height="68" rx="12" className="ms-frame" />
          <circle cy="-6" r="11" className="ms-person" />
          <path d="M-20 26 a 20 16 0 0 1 40 0 Z" className="ms-person" />
        </g>
        <path d="M112 22 C 128 8, 156 6, 172 18" className="ms-swap" />
        <path d="M166 10 L 173 19 L 162 21" className="ms-swap" />
        <g transform="translate(184 68) rotate(6)">
          <rect x="-38" y="-38" width="76" height="76" rx="14" className="ms-empty" />
          <path d="M-10 -10 L 10 10 M10 -10 L -10 10" className="ms-empty-x" />
        </g>
      </g>
    );
  }
  return (
    <g>
      {/* The old picture, tilted back and faded. */}
      <g transform="translate(132 64) rotate(-12)" className="ms-old">
        <rect x="-34" y="-34" width="68" height="68" rx="12" className="ms-frame" />
        <circle cy="-6" r="11" className="ms-person" />
        <path d="M-20 26 a 20 16 0 0 1 40 0 Z" className="ms-person" />
      </g>
      {/* The swap. */}
      <path d="M112 22 C 128 8, 156 6, 172 18" className="ms-swap" />
      <path d="M166 10 L 173 19 L 162 21" className="ms-swap" />
      {/* The new one in front. */}
      <g transform="translate(184 68) rotate(6)">
        <rect x="-38" y="-38" width="76" height="76" rx="14" className="ms-frame" />
        <rect x="-32" y="-32" width="64" height="64" rx="10" className="ms-c1" />
        <circle cy="-8" r="12" className="ms-lit" />
        <path d="M-22 32 a 22 18 0 0 1 44 0 Z" className="ms-lit" />
        {pictureUrl ? (
          <>
            <clipPath id={clip}>
              <rect x="-32" y="-32" width="64" height="64" rx="10" />
            </clipPath>
            <image href={pictureUrl} x="-32" y="-32" width="64" height="64" clipPath={`url(#${clip})`} preserveAspectRatio="xMidYMid slice" />
          </>
        ) : null}
      </g>
      <g transform="translate(222 30)">
        <circle r="10" className="ms-spark-glow" />
        <path d="M0 -9 L 2.6 -2.6 L 9 0 L 2.6 2.6 L 0 9 L -2.6 2.6 L -9 0 L -2.6 -2.6 Z" className="ms-spark" />
      </g>
    </g>
  );
}

/** Renamed: a name tag with the old name struck through and the new one written in. */
function NameTag() {
  return (
    <g>
      <g transform="translate(160 62) rotate(-4)">
        {/* The tag, on its string. */}
        <path d="M-62 -30 C -80 -46, -96 -40, -104 -52" className="ms-string" />
        <path d="M-74 -30 H 74 a 10 10 0 0 1 10 10 V 30 a 10 10 0 0 1 -10 10 H -74 L -92 5 Z" className="ms-tag" />
        <circle cx="-74" cy="5" r="4" className="ms-sky-dot" />
        {/* The old name, crossed out. */}
        <rect x="-56" y="-16" width="70" height="8" rx="4" className="ms-old-name" />
        <path d="M-60 -12 H 18" className="ms-strike" />
        {/* The new one. */}
        <rect x="-56" y="6" width="96" height="10" rx="5" className="ms-c1" />
      </g>
      {/* The pen that wrote it. */}
      <g transform="translate(236 70) rotate(40)">
        <rect x="-5" y="-34" width="10" height="44" rx="2" className="ms-c2" />
        <rect x="-5" y="-34" width="10" height="8" rx="2" className="ms-lit" />
        <path d="M-5 10 L 0 22 L 5 10 Z" className="ms-nib" />
      </g>
    </g>
  );
}
