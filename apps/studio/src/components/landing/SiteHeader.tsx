'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { RollLabel } from './RollLabel';
import { Wordmark } from './Wordmark';

const LINKS = [
  { href: '#how', label: 'How it works' },
  { href: '#ready', label: 'What you need' },
  { href: '#faq', label: 'FAQ' },
] as const;

export function SiteHeader() {
  const [scrolled, setScrolled] = useState(false);
  const [active, setActive] = useState(-1);
  const [hover, setHover] = useState<number | null>(null);
  const [indicator, setIndicator] = useState({ x: 0, w: 0, on: false });
  const linkRefs = useRef<(HTMLAnchorElement | null)[]>([]);
  const menuRef = useRef<HTMLDetailsElement | null>(null);

  // One rAF-throttled scroll listener: header state + which section is being read.
  useEffect(() => {
    let frame = 0;
    const update = () => {
      frame = 0;
      setScrolled(window.scrollY > 12);
      const line = window.innerHeight * 0.4;
      let current = -1;
      LINKS.forEach((l, i) => {
        const el = document.querySelector(l.href);
        if (el && el.getBoundingClientRect().top < line) current = i;
      });
      setActive(current);
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    update();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
    };
  }, []);

  const target = hover ?? active;
  useEffect(() => {
    const el = target >= 0 ? linkRefs.current[target] : null;
    setIndicator((prev) => (el ? { x: el.offsetLeft, w: el.offsetWidth, on: true } : { ...prev, on: false }));
  }, [target, scrolled]);

  const closeMenu = () => menuRef.current?.removeAttribute('open');

  return (
    <header className={`lp-header${scrolled ? ' is-scrolled' : ''}`}>
      <div className="lp-header-pill">
        <Wordmark />
        <nav aria-label="Primary" className="lp-nav" onMouseLeave={() => setHover(null)}>
          <span
            className="lp-nav-indicator"
            aria-hidden="true"
            style={{ transform: `translateX(${indicator.x}px)`, width: indicator.w, opacity: indicator.on ? 1 : 0 }}
          />
          {LINKS.map((l, i) => (
            <a
              key={l.href}
              href={l.href}
              ref={(el) => {
                linkRefs.current[i] = el;
              }}
              className="lp-nav-link"
              aria-current={active === i ? 'location' : undefined}
              onMouseEnter={() => setHover(i)}
              onFocus={() => setHover(i)}
              onBlur={() => setHover(null)}
            >
              {l.label}
            </a>
          ))}
        </nav>
        <Link href="/discover" className="lp-btn lp-btn--primary lp-btn--sm">
          <RollLabel text="Start your website" />
        </Link>
        <details className="lp-menu" ref={menuRef}>
          <summary aria-label="Menu">
            <span />
            <span />
          </summary>
          <div className="lp-menu-sheet">
            {LINKS.map((l) => (
              <a key={l.href} href={l.href} onClick={closeMenu}>
                {l.label}
              </a>
            ))}
          </div>
        </details>
      </div>
    </header>
  );
}
