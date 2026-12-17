// Fictional example businesses for the hero. Each one deliberately looks nothing like the others.
export type ShowcaseLayout = 'split' | 'centered' | 'menu' | 'grid';

export interface ShowcaseSite {
  id: string;
  tab: string;
  phrase: string;
  domain: string;
  name: string;
  tagline: string;
  cta: string;
  items: readonly { label: string; price?: string }[];
  layout: ShowcaseLayout;
  theme: { bg: string; fg: string; accent: string; font: string; photo: string };
}

export const SHOWCASE: readonly ShowcaseSite[] = [
  {
    id: 'bakery',
    tab: 'Bakery',
    phrase: 'bakery in Mysuru',
    domain: 'morrowandcrumb.in',
    name: 'Morrow & Crumb',
    tagline: 'Slow-fermented sourdough, baked every morning near Devaraja Market.',
    cta: 'See today’s bakes',
    items: [{ label: 'Country loaf' }, { label: 'Cardamom bun' }, { label: 'Ragi sourdough' }],
    layout: 'split',
    theme: {
      bg: '#F6EEDF',
      fg: '#3A2A20',
      accent: '#B8742F',
      font: 'Georgia, "Times New Roman", serif',
      photo: 'linear-gradient(135deg,#ecd3ab 0%,#b9825a 58%,#6f4630 100%)',
    },
  },
  {
    id: 'tailor',
    tab: 'Tailor',
    phrase: 'tailor in Jaipur',
    domain: 'rangreztailors.in',
    name: 'Rangrez',
    tagline: 'Bridal lehengas and sherwanis, hand-finished in the old city.',
    cta: 'Book a fitting',
    items: [{ label: 'Bridal' }, { label: 'Sherwani' }, { label: 'Alterations' }],
    layout: 'centered',
    theme: {
      bg: '#FADCD5',
      fg: '#6E0F31',
      accent: '#D93D74',
      font: 'var(--font-anybody), sans-serif',
      photo: 'repeating-linear-gradient(90deg,#6E0F31 0 6px,#D93D74 6px 12px,#F2A541 12px 18px,#FADCD5 18px 24px)',
    },
  },
  {
    id: 'tea',
    tab: 'Tea stall',
    phrase: 'tea stall in Kolkata',
    domain: 'dadascha.in',
    name: 'Dada’s Cha',
    tagline: 'Bhaar cha and fish fry on College Street, 6am to 10pm.',
    cta: 'Find the stall',
    items: [
      { label: 'Bhaar cha', price: '₹15' },
      { label: 'Lebu cha', price: '₹12' },
      { label: 'Fish fry', price: '₹60' },
      { label: 'Toast & ghugni', price: '₹40' },
    ],
    layout: 'menu',
    theme: {
      bg: '#103B2C',
      fg: '#F4EBD0',
      accent: '#F4C430',
      font: 'var(--font-mukta), sans-serif',
      photo: 'radial-gradient(circle at 30% 30%,#c98b4a,#7a4a22 70%)',
    },
  },
  {
    id: 'salon',
    tab: 'Salon',
    phrase: 'salon in Pune',
    domain: 'studiokesh.in',
    name: 'Studio Kesh',
    tagline: 'Cuts, colour and quiet. Koregaon Park, by appointment.',
    cta: 'Book on WhatsApp',
    items: [{ label: 'Cut' }, { label: 'Colour' }, { label: 'Care' }],
    layout: 'grid',
    theme: {
      bg: '#FFFFFF',
      fg: '#111111',
      accent: '#111111',
      font: 'ui-monospace, SFMono-Regular, Menlo, monospace',
      photo: 'linear-gradient(160deg,#d9d9d9,#8a8a8a)',
    },
  },
];
