// Aakaar design kit behaviours. Dependency-free; every hook is a data attribute.
//   [data-reveal]          fade/rise in when scrolled into view ("fade" | "scale" variants)
//   [data-reveal-group]    staggers the [data-reveal] children inside it
//   [data-nav]             gets .is-scrolled once the page scrolls
//   [data-nav-toggle]      button that opens/closes the element named by aria-controls
//   [data-count-to="120"]  counts up to the number when visible (keeps prefix/suffix attrs)
(() => {
  const root = document.documentElement;
  root.classList.remove('no-js');
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  document.querySelectorAll('[data-reveal-group]').forEach((group) => {
    group.querySelectorAll('[data-reveal]').forEach((el, i) => el.style.setProperty('--k-reveal-i', String(i)));
  });

  const revealables = document.querySelectorAll('[data-reveal]');
  if (reduceMotion || !('IntersectionObserver' in window)) {
    revealables.forEach((el) => el.classList.add('is-in'));
  } else {
    const io = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (!entry.isIntersecting) return;
          entry.target.classList.add('is-in');
          io.unobserve(entry.target);
        });
      },
      { rootMargin: '0px 0px -8% 0px', threshold: 0.12 }
    );
    revealables.forEach((el) => io.observe(el));
  }

  const navs = document.querySelectorAll('[data-nav]');
  if (navs.length) {
    const onScroll = () => navs.forEach((nav) => nav.classList.toggle('is-scrolled', window.scrollY > 8));
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
  }

  document.querySelectorAll('[data-nav-toggle]').forEach((btn) => {
    const target = document.getElementById(btn.getAttribute('aria-controls') || '');
    if (!target) return;
    const setOpen = (open) => {
      btn.setAttribute('aria-expanded', String(open));
      target.toggleAttribute('data-open', open);
      root.classList.toggle('k-menu-open', open);
    };
    btn.addEventListener('click', () => setOpen(btn.getAttribute('aria-expanded') !== 'true'));
    target.querySelectorAll('a').forEach((a) => a.addEventListener('click', () => setOpen(false)));
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && btn.getAttribute('aria-expanded') === 'true') {
        setOpen(false);
        btn.focus();
      }
    });
  });

  const counters = document.querySelectorAll('[data-count-to]');
  const runCounter = (el) => {
    const to = Number(el.getAttribute('data-count-to'));
    const decimals = (el.getAttribute('data-count-to').split('.')[1] || '').length;
    const prefix = el.getAttribute('data-prefix') || '';
    const suffix = el.getAttribute('data-suffix') || '';
    if (reduceMotion || !Number.isFinite(to)) {
      el.textContent = prefix + to.toFixed(decimals) + suffix;
      return;
    }
    const start = performance.now();
    const duration = 1400;
    const tick = (now) => {
      const t = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      el.textContent = prefix + (to * eased).toFixed(decimals) + suffix;
      if (t < 1) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  };
  if (counters.length && 'IntersectionObserver' in window) {
    const cio = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return;
        runCounter(entry.target);
        cio.unobserve(entry.target);
      });
    });
    counters.forEach((el) => cio.observe(el));
  } else {
    counters.forEach(runCounter);
  }
})();
