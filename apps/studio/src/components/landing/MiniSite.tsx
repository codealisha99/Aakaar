import type { CSSProperties } from 'react';
import { cx } from '../ui';
import type { ShowcaseLayout, ShowcaseSite } from './showcase';

// Sized in container units (cqi) so each mini site scales with the browser frame around it.

const NAV: Record<ShowcaseLayout, string> = {
  split: 'text-[2.2cqi] font-bold',
  centered: 'font-sans text-[1.9cqi] font-bold tracking-[0.04em]',
  menu: 'text-[2.2cqi] font-bold',
  grid: 'text-[2.2cqi] font-normal lowercase',
};

const TITLE: Record<ShowcaseLayout, string> = {
  split: 'text-[7cqi] leading-[0.95] tracking-[-0.02em]',
  centered: 'text-[13cqi] font-black uppercase leading-[0.95] tracking-[0.01em] wdth-55',
  menu: 'text-[8cqi] font-bold leading-[0.95] tracking-[-0.02em] text-(--s-accent)',
  grid: 'text-[7cqi] leading-[0.95] tracking-[-0.02em]',
};

const TAG_BASE = 'max-w-[40ch] text-[2.1cqi] leading-[1.45] opacity-80';
const TAG: Record<ShowcaseLayout, string> = {
  split: cx(TAG_BASE, 'mt-[1.6cqi] mb-[2.4cqi]'),
  centered: cx(TAG_BASE, 'mt-[1.6cqi] mb-[2.4cqi] font-[Georgia,serif] italic'),
  menu: cx(TAG_BASE, 'mt-[1.6cqi] mb-[2.4cqi]'),
  grid: cx(TAG_BASE, 'mt-[1.2cqi]'),
};

const CTA_PILL = 'inline-block px-[2.6cqi] py-[1.3cqi] font-sans text-[1.9cqi] font-semibold';
const CTA: Record<ShowcaseLayout, string> = {
  split: cx(CTA_PILL, 'rounded-full bg-(--s-accent) text-(--s-bg)'),
  centered: cx(CTA_PILL, 'rounded-[0.6cqi] bg-(--s-accent) text-(--s-bg)'),
  menu: cx(CTA_PILL, 'rounded-full border-[0.3cqi] border-(--s-accent) text-(--s-accent)'),
  grid: 'inline-block border-b-[0.3cqi] border-current pb-[0.4cqi] text-[1.9cqi] font-semibold',
};

const PHOTO = 'bg-(--s-photo)';
const TILE_PHOTOS = ['min-h-[36cqi]', 'min-h-[26cqi] brightness-110', 'min-h-[31cqi] brightness-85'];

/** A tiny, non-interactive rendering of one example website. Purely illustrative. */
export function MiniSite({ site }: { site: ShowcaseSite }) {
  const { theme } = site;
  const style = {
    '--s-bg': theme.bg,
    '--s-fg': theme.fg,
    '--s-accent': theme.accent,
    '--s-font': theme.font,
    '--s-photo': theme.photo,
  } as CSSProperties;

  return (
    <div
      className="flex h-full flex-col gap-[3cqi] overflow-hidden bg-(--s-bg) px-[4cqi] py-[3.2cqi] font-(family-name:--s-font) text-(--s-fg)"
      style={style}
    >
      <div className={cx('flex items-center justify-between', NAV[site.layout])}>
        <span>{site.name}</span>
        <span className="flex gap-[1.6cqi]">
          {[0, 1, 2].map((i) => (
            <i key={i} className="h-[0.8cqi] w-[6cqi] rounded-[1cqi] bg-current opacity-35" />
          ))}
        </span>
      </div>
      <Body site={site} />
    </div>
  );
}

function Body({ site }: { site: ShowcaseSite }) {
  const { layout } = site;
  const intro = (
    <>
      <div className={TITLE[layout]}>{site.name}</div>
      <p className={TAG[layout]}>{site.tagline}</p>
    </>
  );
  const cta = <span className={CTA[layout]}>{site.cta}</span>;

  switch (layout) {
    case 'split':
      return (
        <>
          <div className="grid grid-cols-[1.15fr_1fr] items-center gap-[3cqi]">
            <div>
              {intro}
              {cta}
            </div>
            <div className={cx(PHOTO, 'min-h-[22cqi] rounded-[1.6cqi]')} />
          </div>
          <div className="grid grid-cols-3 gap-[2cqi] text-[1.9cqi]">
            {site.items.map((it) => (
              <div key={it.label} className="rounded-[1.6cqi] bg-white/55 p-[1.4cqi]">
                <div className={cx(PHOTO, 'mb-[1.2cqi] min-h-[9cqi] rounded-[1.6cqi]')} />
                {it.label}
              </div>
            ))}
          </div>
        </>
      );
    case 'centered':
      return (
        <div className="flex flex-1 flex-col items-center justify-center text-center">
          <div className={cx(PHOTO, 'mb-[3cqi] h-[2.4cqi] w-[30cqi] rounded-[1cqi]')} />
          {intro}
          <div className="mb-[3cqi] flex gap-[1.4cqi]">
            {site.items.map((it) => (
              <span
                key={it.label}
                className="rounded-full border-[0.25cqi] border-current px-[2cqi] py-[0.8cqi] font-sans text-[1.8cqi]"
              >
                {it.label}
              </span>
            ))}
          </div>
          {cta}
        </div>
      );
    case 'menu':
      return (
        <div className="grid flex-1 grid-cols-2 items-center gap-[5cqi]">
          <div>
            {intro}
            {cta}
          </div>
          <ul className="rounded-[2cqi] border-[0.25cqi] border-dashed border-[rgb(244_235_208/0.35)] p-[3cqi] text-[2.4cqi]">
            {site.items.map((it) => (
              <li key={it.label} className="flex gap-[1cqi] py-[1.2cqi]">
                {/* The dotted leader between dish and price. */}
                <span className="flex flex-1 gap-[1cqi] after:flex-1 after:-translate-y-[0.8cqi] after:border-b-[0.25cqi] after:border-dotted after:border-[rgb(244_235_208/0.4)] after:content-['']">
                  {it.label}
                </span>
                <b className="text-(--s-accent)">{it.price}</b>
              </li>
            ))}
          </ul>
        </div>
      );
    case 'grid':
      return (
        <div>
          <div className="grid grid-cols-[1.3fr_1fr_1fr] items-end gap-[1.6cqi]">
            {site.items.map((it, i) => (
              <figure key={it.label} className="text-[1.8cqi]">
                <div className={cx(PHOTO, 'mb-[1cqi]', TILE_PHOTOS[i])} />
                <figcaption>{it.label}</figcaption>
              </figure>
            ))}
          </div>
          <p className={TAG.grid}>{site.tagline}</p>
          {cta}
        </div>
      );
  }
}
