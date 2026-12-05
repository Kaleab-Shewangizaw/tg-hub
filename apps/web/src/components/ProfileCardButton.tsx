'use client';

import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { IconDownload, IconX } from './icons';
import { isProfileColor, PROFILE_COLORS, type ProfileColorId } from './profileColors';

const KEY = 'tally.profileCardColor';

/**
 * The profile card, for its owner: pick a colour, see it, download it.
 * Every colour starts loading when the dialog opens, and the card on screen
 * stays until the next one is ready, so switching never flashes empty.
 */
export function ProfileCardButton({ handle, fallback }: { handle: string; fallback: ProfileColorId }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  const [color, setColor] = useState<ProfileColorId>(fallback);
  // The colour whose picture is on screen; it catches up with `color` once that one has loaded.
  const [shown, setShown] = useState<ProfileColorId | null>(null);
  const src = (id: ProfileColorId) => `/u/${handle}/card/profile?color=${id}`;

  useEffect(() => {
    const el = ref.current;
    if (open && el && !el.open) el.showModal();
  }, [open]);

  useEffect(() => {
    if (!open) return;
    // The picked colour first, then the rest, so any swatch is ready by the time it's tapped.
    const order = [color, ...PROFILE_COLORS.map((c) => c.id).filter((id) => id !== color)];
    const imgs = order.map((id) => {
      const img = new Image();
      img.src = src(id);
      return img;
    });
    return () => imgs.forEach((img) => (img.src = ''));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per opening
  }, [open]);

  const show = () => {
    const saved = localStorage.getItem(KEY);
    if (isProfileColor(saved)) setColor(saved);
    setOpen(true);
  };
  const pick = (id: ProfileColorId) => {
    setColor(id);
    localStorage.setItem(KEY, id);
  };
  const close = () => ref.current?.close();

  return (
    <>
      <button type="button" className="btn btn-ghost profile-card-dl" onClick={show} aria-label="Download profile card" title="Download profile card">
        <IconDownload size={16} />
      </button>
      {open
        ? createPortal(
            <dialog ref={ref} className="pcard-dialog" onClose={() => setOpen(false)} onClick={(e) => e.target === e.currentTarget && close()} aria-labelledby="pcard-title">
              <div className="pcard-head">
                <h2 id="pcard-title">Your profile card</h2>
                <button type="button" className="pcard-close" onClick={close} aria-label="Close">
                  <IconX size={18} />
                </button>
              </div>
              <div className="pcard-preview">
                {shown ? (
                  // eslint-disable-next-line @next/next/no-img-element -- a generated PNG
                  <img src={src(shown)} alt="Your profile card" />
                ) : null}
                {shown !== color ? (
                  <>
                    {/* The next colour loads out of sight and takes over when it's ready. */}
                    {/* eslint-disable-next-line @next/next/no-img-element -- a generated PNG */}
                    <img key={color} src={src(color)} alt="" className="pcard-next" onLoad={() => setShown(color)} />
                    <span className="pcard-spin" aria-label="Loading" />
                  </>
                ) : null}
              </div>
              <div className="pcard-colors" role="radiogroup" aria-label="Card colour">
                {PROFILE_COLORS.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    role="radio"
                    aria-checked={c.id === color}
                    aria-label={c.name}
                    title={c.name}
                    className="pcard-swatch"
                    style={{ '--sw': c.hex } as React.CSSProperties}
                    onClick={() => pick(c.id)}
                  />
                ))}
              </div>
              <a href={`${src(color)}&download=1`} download className="pcard-save">
                <IconDownload size={16} /> Download
              </a>
            </dialog>,
            document.body,
          )
        : null}
    </>
  );
}
