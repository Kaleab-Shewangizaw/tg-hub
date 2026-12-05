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

  // The cards load one at a time, starting from the one on screen: asked for all at
  // once, the server draws them in turn and the first would wait behind the rest.
  useEffect(() => {
    if (!open) return;
    let stopped = false;
    let img: HTMLImageElement | null = null;
    const order = [...cards.slice(index), ...cards.slice(0, index)];
    const loadNext = (i: number) => {
      if (stopped || i >= order.length) return;
      img = new Image();
      img.onload = img.onerror = () => loadNext(i + 1);
      img.src = src(order[i]!);
    };
    loadNext(0);
    return () => {
      stopped = true;
      if (img) img.onload = img.onerror = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per opening, from where it opens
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
  /** On a computer: how many cards have been saved so far. */
  const [saved, setSaved] = useState(0);

  const downloadAll = async () => {
    setState('working');
    setSaved(0);
    try {
      const files = await Promise.all(
        cards.map(async (c) => {
          const res = await fetch(`${base}/card/${c.kind}?year=${year}`);
          if (!res.ok) throw new Error(String(res.status));
          return { name: `${String(cards.indexOf(c) + 1).padStart(2, '0')}-${c.kind}.png`, blob: await res.blob() };
        }),
      );
      const prefix = `tally-${base.split('/').pop()}-${year}`;
      // Phones: the share sheet, which saves each picture straight to Photos. Elsewhere: each card as its own PNG.
      const asFiles = files.map((f) => new File([f.blob], f.name, { type: 'image/png' }));
      if (window.matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: asFiles })) {
        await navigator.share({ files: asFiles, title: `${year} recap` });
      } else {
        for (const [i, f] of files.entries()) {
          const url = URL.createObjectURL(f.blob);
          const a = document.createElement('a');
          a.href = url;
          a.download = `${prefix}-${f.name}`;
          document.body.append(a);
          a.click();
          a.remove();
          setTimeout(() => URL.revokeObjectURL(url), 10_000);
          setSaved(i + 1);
          // Browsers drop downloads that start in the same instant; a short pause lets each one through.
          if (i < files.length - 1) await new Promise((r) => setTimeout(r, 400));
        }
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
          <IconDownload size={16} /> {state === 'working' ? (saved ? `Saving ${saved} of ${cards.length}…` : 'Preparing…') : state === 'done' ? 'Saved. Save again' : `Download all ${cards.length}`}
        </button>
        <Link href={allHref} className="btn btn-ghost">
          See all cards
        </Link>
      </div>
      {state === 'failed' ? <p className="rstory-error">Couldn’t prepare the cards. Try again, or save them one by one.</p> : null}
      {state === 'done' && saved > 0 ? <p className="rstory-note">Saved {saved} pictures. If your browser asks, allow it to download several files.</p> : null}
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
