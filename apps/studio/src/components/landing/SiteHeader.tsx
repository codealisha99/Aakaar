'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { useHasSession } from '../../lib/account';
import { button, cx } from '../ui';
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
  const hasSession = useHasSession();
  const account = hasSession
    ? { href: '/dashboard', label: 'My websites' }
    : { href: '/signin', label: 'Sign in' };

  return (
    <header
      className={cx(
        'pointer-events-none sticky top-0 z-50 pt-3.5 transition-[padding] duration-[350ms] ease-out',
        scrolled && 'px-4',
      )}
    >
      {/* At rest the bar lines up with the page's content column (`wrap`); scrolled it shrinks to a pill. */}
      <div
        className={cx(
          'pointer-events-auto mx-auto flex items-center gap-3 rounded-[20px] border py-2',
          'transition-[background-color,border-color,box-shadow,max-width,padding] duration-[350ms] ease-out',
          scrolled
            ? 'max-w-[860px] border-line bg-white/82 pr-2 pl-4 shadow-[0_10px_30px_-18px_rgb(27_30_79/0.35)] backdrop-blur-[16px] backdrop-saturate-[1.6]'
            : 'max-w-[1240px] border-transparent px-6',
        )}
      >
        <Wordmark />
        <nav aria-label="Primary" className="relative ml-auto flex max-[760px]:hidden" onMouseLeave={() => setHover(null)}>
          <span
            className="absolute inset-y-0 left-0 rounded-[11px] bg-mist transition-[transform,width,opacity] duration-400 ease-out"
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
              className="relative z-1 px-3.5 py-[9px] text-[14.5px] font-medium text-ink-2 transition-colors hover:text-ink aria-[current]:text-ink"
              aria-current={active === i ? 'location' : undefined}
              onMouseEnter={() => setHover(i)}
              onFocus={() => setHover(i)}
              onBlur={() => setHover(null)}
            >
              {l.label}
            </a>
          ))}
        </nav>
        <Link href={account.href} className={cx(button('text', 'sm'), 'max-[760px]:hidden')}>
          {account.label}
        </Link>
        <Link href="/discover" className={cx(button('primary', 'sm'), 'ml-1 max-[760px]:ml-auto')}>
          <RollLabel text="Start your website" />
        </Link>
        <details className="group/menu relative hidden max-[760px]:block" ref={menuRef}>
          <summary
            aria-label="Menu"
            className="grid size-10 cursor-pointer list-none place-content-center gap-[5px] rounded-[11px] shadow-[inset_0_0_0_1.5px_var(--color-line-strong)] [&::-webkit-details-marker]:hidden"
          >
            <span className="block h-[1.75px] w-4 rounded-[2px] bg-ink transition-transform duration-300 ease-out group-open/menu:translate-y-[3.4px] group-open/menu:rotate-45" />
            <span className="block h-[1.75px] w-4 rounded-[2px] bg-ink transition-transform duration-300 ease-out group-open/menu:-translate-y-[3.4px] group-open/menu:-rotate-45" />
          </summary>
          <div className="absolute top-[calc(100%+10px)] right-0 grid min-w-[220px] origin-top-right animate-pop rounded-2xl border border-line bg-white p-2 shadow-[0_20px_50px_-20px_rgb(27_30_79/0.4)]">
            {LINKS.map((l) => (
              <a key={l.href} href={l.href} onClick={closeMenu} className="rounded-md px-3.5 py-3 font-medium hover:bg-mist">
                {l.label}
              </a>
            ))}
            <Link href={account.href} onClick={closeMenu} className="rounded-md px-3.5 py-3 font-medium hover:bg-mist">
              {account.label}
            </Link>
          </div>
        </details>
      </div>
    </header>
  );
}
