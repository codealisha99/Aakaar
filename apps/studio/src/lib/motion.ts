import gsap from 'gsap';

export function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/**
 * Coordinated entrance timeline for the Aakaar landing hero.
 * Returns a cleanup function that reverts the GSAP context on unmount.
 */
export function animateLandingEntrance(rootEl: HTMLElement): () => void {
  if (prefersReducedMotion()) {
    return () => {};
  }

  const ctx = gsap.context(() => {
    const tl = gsap.timeline({ defaults: { ease: 'power3.out' } });
    tl.from('[data-gsap="brand-mark"]', { opacity: 0, y: -6, duration: 0.35 })
      .from('[data-gsap="hero-stagger"]', { opacity: 0, y: 22, duration: 0.7, stagger: 0.08 }, '-=0.15')
      .from('[data-gsap="hero-visual"]', { opacity: 0, y: 30, scale: 0.98, duration: 0.9 }, '-=0.6');
  }, rootEl);

  return () => ctx.revert();
}

/** Adds `is-visible` to every `.reveal` element as it scrolls into view. */
export function observeReveals(rootEl: HTMLElement): () => void {
  const targets = Array.from(rootEl.querySelectorAll<HTMLElement>('.reveal'));
  if (prefersReducedMotion() || typeof IntersectionObserver === 'undefined') {
    targets.forEach((el) => el.classList.add('is-visible'));
    return () => {};
  }
  const observer = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting) {
          entry.target.classList.add('is-visible');
          observer.unobserve(entry.target);
        }
      }
    },
    { rootMargin: '0px 0px -8% 0px', threshold: 0.12 }
  );
  targets.forEach((el) => observer.observe(el));
  return () => observer.disconnect();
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
