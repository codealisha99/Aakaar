/**
 * Reads facts a business already publishes on its own website (JSON-LD, meta tags, tel:/mailto: links).
 * Deterministic on purpose: only text that is literally on the page is returned, and the owner confirms it.
 */

export interface ImportedBusinessDetails {
  businessName?: string;
  description?: string;
  phone?: string;
  email?: string;
  address?: string;
  hours?: string;
  socialLinks: string[];
  imageUrls: string[];
}

const PRIVATE_V4 = [
  /^0\./,
  /^10\./,
  /^127\./,
  /^169\.254\./,
  /^172\.(1[6-9]|2\d|3[01])\./,
  /^192\.168\./,
  /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./,
];

/**
 * Refuses hosts that point inside a network (SSRF guard for the importer).
 * ponytail: hostname/IP-literal check only; a public name that resolves to a private IP (DNS rebinding)
 * is not caught. Cloudflare Workers can't reach private networks anyway; add a resolver check if this
 * ever runs on a server with internal neighbours.
 */
export function isBlockedHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '');
  if (!host || host === 'localhost' || !host.includes('.') && !host.includes(':')) return true;
  if (/\.(localhost|local|internal|lan|home|corp|intranet)$/.test(host)) return true;
  if (/^\d+\.\d+\.\d+\.\d+$/.test(host)) return PRIVATE_V4.some((re) => re.test(host));
  // Businesses are reached by name; refusing every IPv6 literal avoids loopback/link-local/v4-mapped tricks.
  return host.includes(':');
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', '#39': "'" };

export function decodeEntities(text: string): string {
  return text
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(Number.parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(Number.parseInt(dec, 10)))
    .replace(/&([a-z]+|#39);/gi, (match, name) => ENTITIES[name.toLowerCase()] ?? match);
}

const clean = (value: unknown, max = 600): string | undefined => {
  if (typeof value !== 'string') return undefined;
  const text = decodeEntities(value).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
  return text ? text.slice(0, max) : undefined;
};

function metaContent(html: string, key: string): string | undefined {
  const tags = html.match(/<meta\b[^>]*>/gi) ?? [];
  for (const tag of tags) {
    const name = /\b(?:name|property)\s*=\s*["']([^"']+)["']/i.exec(tag)?.[1]?.toLowerCase();
    if (name === key) return clean(/\bcontent\s*=\s*["']([^"']*)["']/i.exec(tag)?.[1]);
  }
  return undefined;
}

const BUSINESS_TYPES =
  /LocalBusiness|Organization|Store|Restaurant|Bakery|CafeOrCoffeeShop|FoodEstablishment|Dentist|MedicalBusiness|HealthAndBeautyBusiness|ProfessionalService|HomeAndConstructionBusiness|LodgingBusiness|SportsActivityLocation|Corporation/;

function jsonLdBusiness(html: string): Record<string, unknown> | undefined {
  const blocks = html.match(/<script[^>]*type\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi) ?? [];
  const candidates: Record<string, unknown>[] = [];
  const visit = (node: unknown) => {
    if (Array.isArray(node)) return node.forEach(visit);
    if (!node || typeof node !== 'object') return;
    const obj = node as Record<string, unknown>;
    const type = Array.isArray(obj['@type']) ? obj['@type'].join(' ') : String(obj['@type'] ?? '');
    if (BUSINESS_TYPES.test(type)) candidates.push(obj);
    if (obj['@graph']) visit(obj['@graph']);
  };
  for (const block of blocks) {
    const json = block.replace(/^<script[^>]*>|<\/script>$/gi, '');
    try {
      visit(JSON.parse(json));
    } catch {
      // ignore malformed JSON-LD
    }
  }
  // Prefer the most specific (local business) entry over a generic Organization.
  return candidates.find((c) => !/^Organization$/.test(String(c['@type']))) ?? candidates[0];
}

function formatAddress(address: unknown): string | undefined {
  if (typeof address === 'string') return clean(address, 300);
  if (address && typeof address === 'object') {
    const a = address as Record<string, unknown>;
    const parts = [a.streetAddress, a.addressLocality, a.addressRegion, a.postalCode, a.addressCountry]
      .map((p) => (typeof p === 'object' && p ? (p as Record<string, unknown>).name : p))
      .map((p) => clean(p, 120))
      .filter(Boolean);
    return parts.length ? parts.join(', ') : undefined;
  }
  return undefined;
}

function formatHours(ld: Record<string, unknown>): string | undefined {
  const raw = ld.openingHours;
  if (typeof raw === 'string') return clean(raw, 300);
  if (Array.isArray(raw)) return clean(raw.filter((x) => typeof x === 'string').join('; '), 300);
  const specs = ld.openingHoursSpecification;
  if (Array.isArray(specs)) {
    const lines = specs
      .map((s) => {
        const spec = s as Record<string, unknown>;
        const days = (Array.isArray(spec.dayOfWeek) ? spec.dayOfWeek : [spec.dayOfWeek])
          .map((d) => String(d ?? '').replace(/^https?:\/\/schema\.org\//, ''))
          .filter(Boolean)
          .join(', ');
        return days && spec.opens && spec.closes ? `${days} ${spec.opens}–${spec.closes}` : '';
      })
      .filter(Boolean);
    return lines.length ? clean(lines.join('; '), 300) : undefined;
  }
  return undefined;
}

const SOCIAL_HOSTS = /^(?:www\.|m\.)?(instagram\.com|facebook\.com|x\.com|twitter\.com|linkedin\.com|youtube\.com|wa\.me|maps\.app\.goo\.gl)$/i;
const ASSET_PATH = /\.(css|js|webp|png|jpe?g|svg|ico|woff2?)(\?|$)/i;

function isSocialProfile(url: string): boolean {
  try {
    const u = new URL(url);
    if (ASSET_PATH.test(u.pathname) || /^\/(help|legal|privacy|policies|terms|about\/|share|sharer|intent)/i.test(u.pathname)) return false;
    return SOCIAL_HOSTS.test(u.hostname) || (/(^|\.)google\.[a-z.]+$/i.test(u.hostname) && u.pathname.startsWith('/maps'));
  } catch {
    return false;
  }
}

/** Instagram/Facebook pages wrap the real name and bio in boilerplate ("Name (@handle) • Instagram photos…"). */
function cleanSocialProfile(name: string | undefined, description: string | undefined, pageUrl: string) {
  if (!/(^|\.)instagram\.com$/i.test(new URL(pageUrl).hostname)) return { name, description };
  const cleanName = name?.replace(/\s*•\s*Instagram.*$/i, '').replace(/\s*\(@[^)]+\)\s*$/, '').trim();
  const bio = description?.match(/on Instagram:\s*["“](.+)["”]\s*$/i)?.[1]?.trim();
  return { name: cleanName || name, description: bio || undefined };
}

export function extractBusinessDetails(html: string, pageUrl: string): ImportedBusinessDetails {
  const ld = jsonLdBusiness(html) ?? {};
  const absolutize = (href: string): string | undefined => {
    try {
      const url = new URL(decodeEntities(href), pageUrl);
      return /^https?:$/.test(url.protocol) ? url.toString() : undefined;
    } catch {
      return undefined;
    }
  };

  const hrefs = Array.from(html.matchAll(/\bhref\s*=\s*["']([^"']+)["']/gi), (m) => m[1]!);
  const tel = hrefs.find((h) => /^tel:/i.test(h))?.replace(/^tel:/i, '');
  const mail = hrefs.find((h) => /^mailto:/i.test(h))?.replace(/^mailto:/i, '').split('?')[0];

  const title = clean(/<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1], 120);
  const businessName =
    clean(ld.name, 120) ?? metaContent(html, 'og:site_name') ?? metaContent(html, 'og:title') ?? title?.split(/\s[|–—-]\s/)[0];

  const sameAs = Array.isArray(ld.sameAs) ? ld.sameAs.filter((x): x is string => typeof x === 'string') : [];
  const socialLinks = Array.from(
    new Set(
      [...sameAs, ...hrefs]
        .map(absolutize)
        .filter((x): x is string => Boolean(x) && isSocialProfile(x!) && new URL(x!).hostname.replace(/^www\./, '') !== new URL(pageUrl).hostname.replace(/^www\./, ''))
    )
  ).slice(0, 8);

  const images = [ld.logo, ld.image, metaContent(html, 'og:image')]
    .flatMap((v) => (Array.isArray(v) ? v : [v]))
    .map((v) => (v && typeof v === 'object' ? (v as Record<string, unknown>).url : v))
    .filter((v): v is string => typeof v === 'string')
    .map(absolutize)
    .filter((x): x is string => Boolean(x));

  const profile = cleanSocialProfile(
    businessName,
    clean(ld.description, 800) ?? metaContent(html, 'description') ?? metaContent(html, 'og:description'),
    pageUrl
  );

  return {
    businessName: profile.name,
    description: profile.description,
    phone: clean(ld.telephone, 40) ?? clean(tel ? decodeURIComponent(tel) : undefined, 40),
    email: clean(ld.email, 120)?.replace(/^mailto:/i, '') ?? clean(mail ? decodeURIComponent(mail) : undefined, 120),
    address: formatAddress(ld.address),
    hours: formatHours(ld),
    socialLinks,
    imageUrls: Array.from(new Set(images)).slice(0, 6),
  };
}
