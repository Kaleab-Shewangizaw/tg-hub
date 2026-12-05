'use client';

import { useLayoutEffect, useRef, useState } from 'react';

/** Post text cut to a few lines, with "Show more" when there's more to read. */
export function ExpandableText({ children }: { children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [long, setLong] = useState(false);
  useLayoutEffect(() => {
    const el = ref.current;
    if (el) setLong(el.scrollHeight > el.clientHeight + 2);
  }, []);
  return (
    <div className="fpost-body">
      <div ref={ref} className={`fpost-text ${open ? '' : 'is-clamped'}`}>
        {children}
      </div>
      {long ? (
        <button type="button" className="fpost-more" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
          {open ? 'Show less' : 'Show more'}
        </button>
      ) : null}
    </div>
  );
}
