'use client';

import { usePathname } from 'next/navigation';
import { useEffect, useRef } from 'react';

/**
 * A <details> dropdown that behaves like a menu: it closes when you click or
 * tap outside it, press Escape (focus returns to the button), choose an item,
 * tab away, or navigate to another page. Clicking the button still toggles it.
 */
export function MenuDetails({ className, children }: { className?: string; children: React.ReactNode }) {
  const ref = useRef<HTMLDetailsElement>(null);
  const pathname = usePathname();

  // Navigation (including back/forward) closes it.
  useEffect(() => {
    if (ref.current) ref.current.open = false;
  }, [pathname]);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const close = (focusButton = false) => {
      if (!el.open) return;
      el.open = false;
      if (focusButton) el.querySelector('summary')?.focus();
    };
    const onPointerDown = (e: PointerEvent) => {
      if (!el.contains(e.target as Node)) close();
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && el.open) {
        e.preventDefault();
        close(true);
      }
    };
    const onFocusOut = (e: FocusEvent) => {
      // Tabbing out of the menu closes it; moving between its items doesn't.
      if (e.relatedTarget && !el.contains(e.relatedTarget as Node)) close();
    };
    const onClick = (e: MouseEvent) => {
      // Choosing an item (a link or the sign-out button) closes the menu.
      if ((e.target as Element).closest('a, button')) close();
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    el.addEventListener('focusout', onFocusOut);
    el.addEventListener('click', onClick);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
      el.removeEventListener('focusout', onFocusOut);
      el.removeEventListener('click', onClick);
    };
  }, []);

  return (
    <details ref={ref} className={className}>
      {children}
    </details>
  );
}
