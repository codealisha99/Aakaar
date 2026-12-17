'use client';

import { useEffect, useRef } from 'react';
import { prefersReducedMotion } from '../../lib/motion';

const LETTERS = 'Aakaar'.split('');
const MIN_W = 50;
const MAX_W = 150;
const REST_W = 100;

/** Giant wordmark whose letters widen near the pointer. Aakaar means "shape". */
export function FooterWordmark() {
  const ref = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const root = ref.current;
    const zone = root?.closest('footer');
    if (!root || !zone || prefersReducedMotion()) return;
    const letters = Array.from(root.children) as HTMLElement[];
    let frame = 0;
    let pointerX = 0;

    const paint = () => {
      frame = 0;
      const reach = root.offsetWidth * 0.3;
      letters.forEach((el) => {
        const r = el.getBoundingClientRect();
        const near = Math.max(0, 1 - Math.abs(pointerX - (r.left + r.width / 2)) / reach);
        el.style.setProperty('--w', String(Math.round(MIN_W + (MAX_W - MIN_W) * near)));
      });
    };
    const onMove = (e: PointerEvent) => {
      pointerX = e.clientX;
      if (!frame) frame = requestAnimationFrame(paint);
    };
    const onLeave = () => letters.forEach((el) => el.style.setProperty('--w', String(REST_W)));

    zone.addEventListener('pointermove', onMove);
    zone.addEventListener('pointerleave', onLeave);
    return () => {
      cancelAnimationFrame(frame);
      zone.removeEventListener('pointermove', onMove);
      zone.removeEventListener('pointerleave', onLeave);
    };
  }, []);

  return (
    <div ref={ref} className="lp-giant" aria-hidden="true">
      {LETTERS.map((ch, i) => (
        <span key={i}>{ch}</span>
      ))}
    </div>
  );
}
