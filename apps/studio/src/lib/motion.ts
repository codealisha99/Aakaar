import gsap from 'gsap';

export function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/**
 * Coordinated enter animation for a single questionnaire question panel.
 * Kills any in-flight tweens on the element to prevent rapid-navigation conflicts.
 */
export function animateQuestionEnter(
  el: HTMLElement | null,
  direction: 'forward' | 'backward'
): void {
  if (!el) return;
  gsap.killTweensOf(el);

  if (prefersReducedMotion()) {
    gsap.set(el, { opacity: 1, y: 0, clearProps: 'transform' });
    return;
  }

  const offset = direction === 'forward' ? 18 : -18;
  gsap.fromTo(
    el,
    { opacity: 0, y: offset },
    {
      opacity: 1,
      y: 0,
      duration: 0.36,
      ease: 'power2.out',
      clearProps: 'transform',
    }
  );
}

/**
 * Smoothly animates the horizontal progress bar fill.
 */
export function animateProgressFill(el: HTMLElement | null, percentage: number): void {
  if (!el) return;
  const clamped = Math.max(0, Math.min(100, percentage));
  gsap.killTweensOf(el);

  if (prefersReducedMotion()) {
    el.style.width = `${clamped}%`;
    return;
  }

  gsap.to(el, {
    width: `${clamped}%`,
    duration: 0.4,
    ease: 'power2.out',
  });
}
