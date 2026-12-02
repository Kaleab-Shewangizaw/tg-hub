'use client';

import { useEffect, useRef, useState } from 'react';
import { ChannelAvatar } from './ChannelAvatar';

/**
 * The channel page's photo: a large circle that opens the full picture (at its
 * real size, up to the window) when clicked. Without a photo, just the circle.
 */
export function ChannelPhotoViewer({ src, title, size }: { src: string | null; title: string; size: number }) {
  const [open, setOpen] = useState(false);
  if (!src) return <ChannelAvatar src={null} title={title} size={size} />;
  return (
    <>
      <button type="button" className="channel-photo-btn" onClick={() => setOpen(true)} aria-haspopup="dialog" aria-label={`View ${title}’s photo`}>
        <ChannelAvatar src={src} title={title} size={size} />
      </button>
      {open ? <PhotoDialog src={src} title={title} onClose={() => setOpen(false)} /> : null}
    </>
  );
}

function PhotoDialog({ src, title, onClose }: { src: string; title: string; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (el && !el.open) el.showModal();
  }, []);
  return (
    <dialog
      ref={ref}
      className="photo-dialog"
      aria-label={`${title}’s photo`}
      onClose={onClose}
      // Any click (on the photo or the backdrop) closes it, like a lightbox.
      onClick={() => ref.current?.close()}
    >
      {/* eslint-disable-next-line @next/next/no-img-element -- our own /media file, shown at its natural size */}
      <img src={src} alt={`${title}’s photo`} />
    </dialog>
  );
}
