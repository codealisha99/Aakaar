import type { CSSProperties } from 'react';
import './minisite.css';
import type { ShowcaseSite } from './showcase';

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
    <div className={`ms ms--${site.layout}`} style={style}>
      <div className="ms-nav">
        <span className="ms-brand">{site.name}</span>
        <span className="ms-links">
          <i />
          <i />
          <i />
        </span>
      </div>
      <Body site={site} />
    </div>
  );
}

function Body({ site }: { site: ShowcaseSite }) {
  switch (site.layout) {
    case 'split':
      return (
        <>
          <div className="ms-split">
            <div>
              <div className="ms-title">{site.name}</div>
              <p className="ms-tag">{site.tagline}</p>
              <span className="ms-cta">{site.cta}</span>
            </div>
            <div className="ms-photo" />
          </div>
          <div className="ms-cards">
            {site.items.map((it) => (
              <div key={it.label} className="ms-card">
                <div className="ms-photo ms-photo--sm" />
                {it.label}
              </div>
            ))}
          </div>
        </>
      );
    case 'centered':
      return (
        <div className="ms-center">
          <div className="ms-stripe" />
          <div className="ms-title">{site.name}</div>
          <p className="ms-tag">{site.tagline}</p>
          <div className="ms-tags">
            {site.items.map((it) => (
              <span key={it.label}>{it.label}</span>
            ))}
          </div>
          <span className="ms-cta">{site.cta}</span>
        </div>
      );
    case 'menu':
      return (
        <div className="ms-menu">
          <div>
            <div className="ms-title">{site.name}</div>
            <p className="ms-tag">{site.tagline}</p>
            <span className="ms-cta">{site.cta}</span>
          </div>
          <ul>
            {site.items.map((it) => (
              <li key={it.label}>
                <span>{it.label}</span>
                <b>{it.price}</b>
              </li>
            ))}
          </ul>
        </div>
      );
    case 'grid':
      return (
        <div className="ms-grid">
          <div className="ms-tiles">
            {site.items.map((it) => (
              <figure key={it.label}>
                <div className="ms-photo" />
                <figcaption>{it.label}</figcaption>
              </figure>
            ))}
          </div>
          <p className="ms-tag">{site.tagline}</p>
          <span className="ms-cta">{site.cta}</span>
        </div>
      );
  }
}
