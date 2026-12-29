'use client';

import { ReactNode, useEffect, useRef, useState } from 'react';
import { cn } from '@/lib/utils';

/**
 * Keeps the filter bar on screen, right under the top bar (which is 4rem tall),
 * while the rest of the page scrolls beneath it.
 */
export function StickyFilter({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [stuck, setStuck] = useState(false);

  useEffect(() => {
    const check = () => {
      const el = ref.current;
      if (el) setStuck(el.getBoundingClientRect().top <= 65); // 64px = top-16
    };
    check();
    window.addEventListener('scroll', check, { passive: true });
    window.addEventListener('resize', check);
    return () => {
      window.removeEventListener('scroll', check);
      window.removeEventListener('resize', check);
    };
  }, []);

  return (
    <div
      ref={ref}
      className={cn(
        // Only from tablet width up: on a phone the filters fill almost half of the screen.
        'z-40 md:sticky md:top-16',
        // Flush with the top bar once stuck, so no page content shows through the rounded corners.
        stuck && '[&>div:not([aria-hidden])]:rounded-t-none'
      )}
    >
      {/* Page background behind the bar while stuck, so scrolling content never shows at its sides or below it. */}
      <div
        aria-hidden
        className={cn(
          'pointer-events-none absolute -inset-x-4 -bottom-2 top-0 -z-10 bg-slate-50 transition-opacity sm:-inset-x-6',
          stuck ? 'opacity-100' : 'opacity-0'
        )}
      />
      {children}
    </div>
  );
}
