'use client';

import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import type { MedalAward } from '@emberly/core';
import { MedalArt } from './MedalArt';

/**
 * An achievement coin on a profile. Hovering or focusing it (or tapping it on
 * a touch screen) opens a card like GitHub's: the coin, its name and tier,
 * what it's for, when it was unlocked and how far the next tier is.
 */

const CARD_WIDTH = 280;
const GAP = 10;
const EDGE = 12;

const unlockedOn = (iso: string) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });

type Spot = { left: number; top: number; arrow: number; below: boolean };

export function AchievementBadge({ m, isOwner }: { m: MedalAward; isOwner: boolean }) {
  const [open, setOpen] = useState(false);
  const [spot, setSpot] = useState<Spot | null>(null);
  const anchor = useRef<HTMLButtonElement>(null);
  const card = useRef<HTMLDivElement>(null);
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const id = useId();

  const show = useCallback(() => {
    if (closeTimer.current) clearTimeout(closeTimer.current);
    setOpen(true);
  }, []);
  // A short delay lets the pointer travel from the coin onto the card.
  const hide = useCallback(() => {
    if (closeTimer.current) clearTimeout(closeTimer.current);
    closeTimer.current = setTimeout(() => setOpen(false), 120);
  }, []);

  // Place the card above the coin (below if there's no room), kept inside the viewport.
  useLayoutEffect(() => {
    if (!open) return;
    const place = () => {
      const a = anchor.current?.getBoundingClientRect();
      const h = card.current?.offsetHeight ?? 0;
      if (!a) return;
      const width = Math.min(CARD_WIDTH, window.innerWidth - EDGE * 2);
      const centre = a.left + a.width / 2;
      const left = Math.min(Math.max(centre - width / 2, EDGE), window.innerWidth - width - EDGE);
      const below = a.top - h - GAP < EDGE;
      setSpot({ left, top: below ? a.bottom + GAP : a.top - h - GAP, arrow: centre - left, below });
    };
    place();
    window.addEventListener('scroll', place, true);
    window.addEventListener('resize', place);
    return () => {
      window.removeEventListener('scroll', place, true);
      window.removeEventListener('resize', place);
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node;
      if (!anchor.current?.contains(t) && !card.current?.contains(t)) setOpen(false);
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onDown);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('pointerdown', onDown);
    };
  }, [open]);

  useEffect(() => () => {
    if (closeTimer.current) clearTimeout(closeTimer.current);
  }, []);

  const tierLabel = m.tier > 1 ? `×${m.tier}` : null;
  const progress = m.next ? Math.min(100, Math.round((m.next.current / m.next.target) * 100)) : null;

  return (
    <>
      <button
        ref={anchor}
        type="button"
        className="achievement"
        aria-label={`${m.name}${tierLabel ? ` ${tierLabel}` : ''}`}
        aria-describedby={open ? id : undefined}
        aria-expanded={open}
        onPointerEnter={(e) => e.pointerType === 'mouse' && show()}
        onPointerLeave={(e) => e.pointerType === 'mouse' && hide()}
        onFocus={show}
        onBlur={hide}
        onClick={() => (open ? setOpen(false) : show())}
      >
        <MedalArt mark={m.mark} image={m.image} tier={m.tier} size={56} />
      </button>
      {open ? (
        <div
          ref={card}
          id={id}
          role="tooltip"
          className={`achievement-card${spot?.below ? ' is-below' : ''}`}
          style={{
            left: spot?.left ?? -9999,
            top: spot?.top ?? -9999,
            width: `min(${CARD_WIDTH}px, calc(100vw - ${EDGE * 2}px))`,
            ['--arrow' as string]: `${spot?.arrow ?? CARD_WIDTH / 2}px`,
          }}
          onPointerEnter={show}
          onPointerLeave={hide}
        >
          <div className="achievement-card-head">
            <MedalArt mark={m.mark} image={m.image} tier={m.tier} size={64} />
            <div>
              <p className="achievement-card-name">
                {m.name}
                {tierLabel ? <span className="achievement-card-tier mono">{tierLabel}</span> : null}
              </p>
              {m.earnedOn ? <p className="achievement-card-date">Unlocked {unlockedOn(m.earnedOn)}</p> : null}
            </div>
          </div>
          <p className="achievement-card-rule">{m.rule}</p>
          {isOwner && m.because ? <p className="achievement-card-because">{m.because}</p> : null}
          {m.next && progress !== null ? (
            <div className="achievement-card-next">
              <p>Next: {m.next.label}</p>
              <div className="achievement-card-progress">
                <div className="achievement-card-bar" aria-hidden="true">
                  <span style={{ width: `${progress}%` }} />
                </div>
                <span className="mono">
                  {m.next.current.toLocaleString('en-US')} / {m.next.target.toLocaleString('en-US')}
                </span>
              </div>
            </div>
          ) : m.tier > 1 && m.tier === m.tierCount ? (
            <p className="achievement-card-max">Highest tier reached</p>
          ) : null}
        </div>
      ) : null}
    </>
  );
}
