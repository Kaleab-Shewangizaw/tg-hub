'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { IconChevron, IconTelegram, IconX } from './icons';

export interface GalleryItem {
  src: string;
  width: number;
  height: number;
  kind: 'photo' | 'video' | 'gif' | 'round' | 'sticker' | 'audio' | 'voice' | 'file' | 'poll';
  durationSec: number | null;
  alt: string;
}

const PLAYABLE = new Set<GalleryItem['kind']>(['video', 'gif', 'round']);

function duration(sec: number): string {
  const s = Math.round(sec);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/**
 * A post's pictures: one large, or a grid of up to four (+N on the last).
 * Clicking opens them full size here, with arrows for albums; videos can't
 * play on Tally, so their cover opens with a link to play it in Telegram.
 */
export function FeedGallery({ items, url }: { items: GalleryItem[]; url: string | null }) {
  const [open, setOpen] = useState<number | null>(null);
  const shown = items.slice(0, 4);
  const single = items.length === 1 ? items[0]! : null;
  // One picture keeps its shape, within 3:4 (tall) and 1.91:1 (wide), like X; the CSS sizes it from --r.
  const ratio = single ? Math.min(1.91, Math.max(0.75, single.width / single.height)) : null;
  return (
    <>
      <div className={`fgal n${shown.length}${single ? ' is-single' : ''}${single?.kind === 'sticker' ? ' is-sticker' : ''}`} style={ratio ? ({ '--r': String(ratio) } as React.CSSProperties) : undefined}>
        {shown.map((m, i) => {
          const more = i === 3 && items.length > 4 ? items.length - 4 : 0;
          return (
            <button key={m.src} type="button" className="fgal-item" onClick={() => setOpen(i)} aria-label={`Open ${m.alt.toLowerCase()}${items.length > 1 ? ` ${i + 1} of ${items.length}` : ''}`}>
              {/* eslint-disable-next-line @next/next/no-img-element -- read live from Telegram through our route; not stored, so no optimizer */}
              <img src={m.src} alt="" width={m.width} height={m.height} loading="lazy" decoding="async" />
              {PLAYABLE.has(m.kind) ? (
                <span className="fgal-play" aria-hidden>
                  <span className="fgal-play-icon">▶</span>
                  {m.durationSec ? <span>{duration(m.durationSec)}</span> : m.kind === 'gif' ? <span>GIF</span> : null}
                </span>
              ) : null}
              {more ? <span className="fgal-more">+{more}</span> : null}
            </button>
          );
        })}
      </div>
      {open != null ? <Viewer items={items} start={open} url={url} onClose={() => setOpen(null)} /> : null}
    </>
  );
}

function Viewer({ items, start, url, onClose }: { items: GalleryItem[]; start: number; url: string | null; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [i, setI] = useState(start);
  const n = items.length;
  const go = useCallback((d: number) => setI((x) => (x + d + n) % n), [n]);
  useEffect(() => {
    const el = ref.current;
    if (el && !el.open) el.showModal();
  }, []);
  const item = items[i]!;
  return (
    <dialog
      ref={ref}
      className="fview"
      aria-label={n > 1 ? `Picture ${i + 1} of ${n}` : 'Picture'}
      onClose={onClose}
      onKeyDown={(e) => {
        if (n > 1 && e.key === 'ArrowRight') go(1);
        if (n > 1 && e.key === 'ArrowLeft') go(-1);
      }}
      // A click on the dark area around the picture closes it.
      onClick={(e) => {
        if (e.target === e.currentTarget || (e.target as HTMLElement).classList.contains('fview-stage')) ref.current?.close();
      }}
    >
      <div className="fview-stage">
        {/* eslint-disable-next-line @next/next/no-img-element -- read live from Telegram through our route */}
        <img key={item.src} src={item.src} alt={item.alt} />
        {PLAYABLE.has(item.kind) && url ? (
          <a href={url} target="_blank" rel="noopener noreferrer" className="fview-watch">
            <IconTelegram size={16} /> Play in Telegram
          </a>
        ) : null}
      </div>
      <button type="button" className="fview-btn fview-close" onClick={() => ref.current?.close()} aria-label="Close">
        <IconX size={20} />
      </button>
      {n > 1 ? (
        <>
          <button type="button" className="fview-btn fview-prev" onClick={() => go(-1)} aria-label="Previous picture">
            <IconChevron size={22} />
          </button>
          <button type="button" className="fview-btn fview-next" onClick={() => go(1)} aria-label="Next picture">
            <IconChevron size={22} />
          </button>
          <p className="fview-count">
            {i + 1} / {n}
          </p>
        </>
      ) : null}
    </dialog>
  );
}
