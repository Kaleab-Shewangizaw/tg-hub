'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { IconChevron, IconDownload, IconX } from './icons';
import type { RecapCardLink } from './RecapCards';

/** How long each card stays up, like a story. */
const SECONDS = 5;

/**
 * The year's recap played like a story: one card at a time, a progress bar
 * per card, tap right or left (or use the arrow keys) to move, hold to pause.
 * The last slide offers every card at once, and the page that lists them.
 */
export function RecapStory({ base, year, title, cards, allHref }: { base: string; year: number; title: string; cards: RecapCardLink[]; allHref: string }) {
  const [open, setOpen] = useState(false);
  const [index, setIndex] = useState(0);
  const [loaded, setLoaded] = useState<Record<number, boolean>>({});
  const [held, setHeld] = useState(false);
  // Paused on purpose (the button or Space), as opposed to held down for a moment.
  const [paused, setPaused] = useState(false);
  const end = cards.length; // The last slide: download all.
  const src = (c: RecapCardLink) => `${base}/card/${c.kind}?year=${year}`;

  const close = useCallback(() => setOpen(false), []);
  const next = useCallback(() => setIndex((i) => Math.min(i + 1, end)), [end]);
  const prev = useCallback(() => setIndex((i) => Math.max(i - 1, 0)), []);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
      else if (e.key === 'ArrowRight') next();
      else if (e.key === 'ArrowLeft') prev();
      else if (e.key === ' ' || e.key === 'k') {
        // Space pauses, like a video, rather than pressing whatever has focus.
        e.preventDefault();
        setPaused((p) => !p);
      }
    };
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = overflow;
      window.removeEventListener('keydown', onKey);
    };
  }, [open, close, next, prev]);

  // Every card starts loading as soon as the story opens, so the next one is ready when it's needed.
  useEffect(() => {
    if (!open) return;
    const imgs = cards.map((c) => {
      const img = new Image();
      img.decoding = 'async';
      img.src = src(c);
      return img;
    });
    return () => imgs.forEach((img) => (img.src = ''));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- src depends only on base and year
  }, [open, cards, base, year]);

  const card = cards[index];
  const playing = !!card && loaded[index] && !held && !paused;

  return (
    <>
      <button
        type="button"
        className="btn btn-sm recap-btn"
        onClick={() => {
          setIndex(0);
          setPaused(false);
          setOpen(true);
        }}
      >
        {/* eslint-disable-next-line @next/next/no-img-element -- bundled 72px emoji */}
        <img src="/emoji/1f389.png" alt="" width={18} height={18} />
        {year} recap
      </button>

      {open
        ? createPortal(
            <div className="rstory" role="dialog" aria-modal="true" aria-label={`${title}, ${year} recap`} onClick={(e) => e.target === e.currentTarget && close()}>
              <button type="button" className="rstory-arrow is-prev" onClick={prev} disabled={index === 0} aria-label="Previous card">
                <IconChevron size={22} />
              </button>
              <div className="rstory-frame">
                {card ? (
                  <>
                    {/* The card, blurred and enlarged, fills the space around it. */}
                    {/* eslint-disable-next-line @next/next/no-img-element -- the same generated PNG, blurred */}
                    {loaded[index] ? <img className="rstory-backdrop" src={src(card)} alt="" aria-hidden /> : null}
                    <div
                      className="rstory-stage"
                      onPointerDown={() => setHeld(true)}
                      onPointerUp={() => setHeld(false)}
                      onPointerLeave={() => setHeld(false)}
                      onPointerCancel={() => setHeld(false)}
                    >
                      {!loaded[index] ? <span className="rstory-spin" aria-label="Loading" /> : null}
                      {paused && loaded[index] ? <span className="rstory-paused">Paused</span> : null}
                      {/* eslint-disable-next-line @next/next/no-img-element -- a generated PNG */}
                      <img key={card.kind} src={src(card)} alt={`${card.label}, ${year}`} className={`rstory-card${loaded[index] ? ' is-in' : ''}`} onLoad={() => setLoaded((l) => ({ ...l, [index]: true }))} draggable={false} />
                      {/* The next card starts loading while this one shows. */}
                      {cards[index + 1] ? <link rel="preload" as="image" href={src(cards[index + 1]!)} /> : null}
                      <button type="button" className="rstory-tap is-prev" onClick={prev} tabIndex={-1} aria-hidden />
                      <button type="button" className="rstory-tap is-next" onClick={next} tabIndex={-1} aria-hidden />
                    </div>
                    <div className="rstory-foot">
                      <span>{card.label}</span>
                      <a href={`${src(card)}&download=1`} download className="rstory-pill">
                        <IconDownload size={15} /> Save
                      </a>
                    </div>
                  </>
                ) : (
                  <EndSlide base={base} year={year} cards={cards} allHref={allHref} onReplay={() => setIndex(0)} onBack={prev} />
                )}
                <div className="rstory-top">
                  <div className="rstory-bars" aria-hidden>
                    {[...cards, null].map((_, i) => (
                      <span key={i} className="rstory-bar">
                        <span
                          key={i === index ? `on-${index}` : 'off'}
                          className={`rstory-fill${i < index ? ' is-done' : i === index && i < end ? ' is-on' : i === end && index === end ? ' is-done' : ''}`}
                          style={i === index ? { animationDuration: `${SECONDS}s`, animationPlayState: playing ? 'running' : 'paused' } : undefined}
                          onAnimationEnd={i === index ? next : undefined}
                        />
                      </span>
                    ))}
                  </div>
                  <div className="rstory-head">
                    <span>
                      <strong>{title}</strong> · {year} recap
                    </span>
                    <span className="rstory-controls">
                      {card ? (
                        <button type="button" className="rstory-close" onClick={() => setPaused((p) => !p)} aria-label={paused ? 'Play' : 'Pause'} aria-pressed={paused} title={paused ? 'Play (Space)' : 'Pause (Space)'}>
                          {paused ? (
                            <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden>
                              <path d="M7 4.5v15l13-7.5z" fill="currentColor" />
                            </svg>
                          ) : (
                            <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden>
                              <rect x="6" y="4.5" width="4" height="15" rx="1.2" fill="currentColor" />
                              <rect x="14" y="4.5" width="4" height="15" rx="1.2" fill="currentColor" />
                            </svg>
                          )}
                        </button>
                      ) : null}
                      <button type="button" className="rstory-close" onClick={close} aria-label="Close">
                        <IconX size={22} />
                      </button>
                    </span>
                  </div>
                </div>
              </div>
              <button type="button" className="rstory-arrow is-next" onClick={next} disabled={index === end} aria-label="Next card">
                <IconChevron size={22} />
              </button>
            </div>,
            document.body,
          )
        : null}
    </>
  );
}

function EndSlide({ base, year, cards, allHref, onReplay, onBack }: { base: string; year: number; cards: RecapCardLink[]; allHref: string; onReplay: () => void; onBack: () => void }) {
  const [state, setState] = useState<'idle' | 'working' | 'done' | 'failed'>('idle');

  const downloadAll = async () => {
    setState('working');
    try {
      const files = await Promise.all(
        cards.map(async (c) => {
          const res = await fetch(`${base}/card/${c.kind}?year=${year}`);
          if (!res.ok) throw new Error(String(res.status));
          return { name: `${String(cards.indexOf(c) + 1).padStart(2, '0')}-${c.kind}.png`, blob: await res.blob() };
        }),
      );
      const name = `tally-${base.split('/').pop()}-${year}-recap`;
      // Phones: the share sheet, which can save straight to Photos. Elsewhere: one zip file.
      const asFiles = files.map((f) => new File([f.blob], f.name, { type: 'image/png' }));
      if (window.matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: asFiles })) {
        await navigator.share({ files: asFiles, title: `${year} recap` });
      } else {
        const zip = await zipStore(await Promise.all(files.map(async (f) => ({ name: f.name, data: new Uint8Array(await f.blob.arrayBuffer()) }))));
        const url = URL.createObjectURL(zip);
        const a = document.createElement('a');
        a.href = url;
        a.download = `${name}.zip`;
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 10_000);
      }
      setState('done');
    } catch (e) {
      // Closing the share sheet isn't a failure.
      setState(e instanceof DOMException && e.name === 'AbortError' ? 'idle' : 'failed');
    }
  };

  return (
    <div className="rstory-end">
      {/* eslint-disable-next-line @next/next/no-img-element -- bundled 72px emoji */}
      <img src="/emoji/1f389.png" alt="" width={72} height={72} />
      <h2>That’s your {year}</h2>
      <p>Want to keep them? Save all {cards.length} cards at once, or pick the ones you like.</p>
      <div className="rstory-end-actions">
        <button type="button" className="btn btn-accent" onClick={downloadAll} disabled={state === 'working'}>
          <IconDownload size={16} /> {state === 'working' ? 'Preparing…' : state === 'done' ? 'Saved. Save again' : `Download all ${cards.length}`}
        </button>
        <Link href={allHref} className="btn btn-ghost">
          See all cards
        </Link>
      </div>
      {state === 'failed' ? <p className="rstory-error">Couldn’t prepare the cards. Try again, or save them one by one.</p> : null}
      <div className="rstory-end-nav">
        <button type="button" className="btn-text" onClick={onBack}>
          <IconChevron size={14} className="rstory-back-icon" /> Back
        </button>
        <button type="button" className="btn-text" onClick={onReplay}>
          Watch again
        </button>
      </div>
    </div>
  );
}

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(data: Uint8Array): number {
  let c = 0xffffffff;
  for (const b of data) c = CRC_TABLE[(c ^ b) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** A zip with the files stored as they are: PNGs don't compress further anyway. */
async function zipStore(files: { name: string; data: Uint8Array }[]): Promise<Blob> {
  const enc = new TextEncoder();
  const parts: BlobPart[] = [];
  const central: BlobPart[] = [];
  let offset = 0;
  let centralSize = 0;
  for (const f of files) {
    const name = enc.encode(f.name);
    const crc = crc32(f.data);
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true);
    local.setUint16(4, 20, true);
    local.setUint16(12, 0x21, true); // 1980-01-01
    local.setUint32(14, crc, true);
    local.setUint32(18, f.data.length, true);
    local.setUint32(22, f.data.length, true);
    local.setUint16(26, name.length, true);
    parts.push(local.buffer, name, f.data as Uint8Array<ArrayBuffer>);

    const dir = new DataView(new ArrayBuffer(46));
    dir.setUint32(0, 0x02014b50, true);
    dir.setUint16(4, 20, true);
    dir.setUint16(6, 20, true);
    dir.setUint16(14, 0x21, true);
    dir.setUint32(16, crc, true);
    dir.setUint32(20, f.data.length, true);
    dir.setUint32(24, f.data.length, true);
    dir.setUint16(28, name.length, true);
    dir.setUint32(42, offset, true);
    central.push(dir.buffer, name);

    offset += 30 + name.length + f.data.length;
    centralSize += 46 + name.length;
  }
  const endRecord = new DataView(new ArrayBuffer(22));
  endRecord.setUint32(0, 0x06054b50, true);
  endRecord.setUint16(8, files.length, true);
  endRecord.setUint16(10, files.length, true);
  endRecord.setUint32(12, centralSize, true);
  endRecord.setUint32(16, offset, true);
  return new Blob([...parts, ...central, endRecord.buffer], { type: 'application/zip' });
}
