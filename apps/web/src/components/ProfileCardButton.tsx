'use client';

import { useEffect, useRef, useState } from 'react';
import { IconDownload, IconX } from './icons';
import { isProfileColor, PROFILE_COLORS, type ProfileColorId } from './profileColors';

const KEY = 'tally.profileCardColor';

/** The profile card, for its owner: pick a colour, see it, download it. */
export function ProfileCardButton({ handle, fallback }: { handle: string; fallback: ProfileColorId }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  const [color, setColor] = useState<ProfileColorId>(fallback);
  const [loading, setLoading] = useState(true);
  const src = `/u/${handle}/card/profile?color=${color}`;

  useEffect(() => {
    const el = ref.current;
    if (open && el && !el.open) el.showModal();
  }, [open]);

  const show = () => {
    const saved = localStorage.getItem(KEY);
    if (isProfileColor(saved) && saved !== color) {
      setColor(saved);
      setLoading(true);
    }
    setOpen(true);
  };
  const pick = (id: ProfileColorId) => {
    if (id === color) return;
    setColor(id);
    setLoading(true);
    localStorage.setItem(KEY, id);
  };

  return (
    <>
      <button type="button" className="btn btn-ghost profile-card-dl" onClick={show} aria-label="Download profile card" title="Download profile card">
        <IconDownload size={16} />
      </button>
      {open ? (
        <dialog ref={ref} className="pcard-dialog" onClose={() => setOpen(false)} onClick={(e) => e.target === e.currentTarget && ref.current?.close()} aria-labelledby="pcard-title">
          <div className="pcard-body">
            <div className="pcard-head">
              <h2 id="pcard-title">Your profile card</h2>
              <button type="button" className="rstory-close pcard-close" onClick={() => ref.current?.close()} aria-label="Close">
                <IconX size={20} />
              </button>
            </div>
            <div className="pcard-preview">
              {loading ? <span className="rstory-spin" aria-label="Loading" /> : null}
              {/* eslint-disable-next-line @next/next/no-img-element -- a generated PNG */}
              <img key={color} src={src} alt="Your profile card" className={loading ? '' : 'is-in'} onLoad={() => setLoading(false)} />
            </div>
            <div className="pcard-colors" role="radiogroup" aria-label="Card colour">
              {PROFILE_COLORS.map((c) => (
                <button key={c.id} type="button" role="radio" aria-checked={c.id === color} aria-label={c.name} title={c.name} className="pcard-swatch" style={{ background: c.hex }} onClick={() => pick(c.id)} />
              ))}
            </div>
            <a href={`${src}&download=1`} download className="btn btn-accent pcard-save">
              <IconDownload size={16} /> Download
            </a>
          </div>
        </dialog>
      ) : null}
    </>
  );
}
