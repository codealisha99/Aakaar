import type { SectionCategory } from './types.js';

export interface SectionBrief {
  id: string;
  category: SectionCategory;
  name: string;
  /** What it is and when a designer reaches for it. */
  brief: string;
}

/**
 * The section variants the kit ships. Every id here has a file at
 * sections/<category>/<id>.html; tests enforce that.
 */
export const SECTION_CATALOG: readonly SectionBrief[] = [
  // nav
  { id: 'nav-classic-bar', category: 'nav', name: 'Classic bar', brief: 'Logo left, links centre or right, one CTA button. Sticky with a hairline bottom border once scrolled. The safe default for any business.' },
  { id: 'nav-centered-logo', category: 'nav', name: 'Centred wordmark', brief: 'Wordmark centred, links split left and right. Editorial, hospitality and luxury feel.' },
  { id: 'nav-overlay-transparent', category: 'nav', name: 'Transparent overlay', brief: 'Sits over a full-bleed hero in light text, no background. For image-led heroes.' },
  { id: 'nav-floating-pill', category: 'nav', name: 'Floating pill', brief: 'Detached rounded bar floating below the top edge with blurred surface. Modern product and agency sites.' },

  // hero
  { id: 'hero-editorial-split', category: 'hero', name: 'Editorial split', brief: 'Large display headline and lede on the left, tall image right with a caption. Calm, magazine-like.' },
  { id: 'hero-fullbleed-image', category: 'hero', name: 'Full-bleed image', brief: 'Edge-to-edge image with a gradient scrim, headline anchored bottom-left. Restaurants, hotels, venues.' },
  { id: 'hero-oversized-type', category: 'hero', name: 'Oversized type', brief: 'One enormous headline spanning the full width, small supporting line and CTA. Portfolios, agencies, statement brands.' },
  { id: 'hero-centered-product', category: 'hero', name: 'Centred product', brief: 'Centred headline, lede, two CTAs, then a wide product or app frame below. SaaS and apps.' },
  { id: 'hero-asymmetric-collage', category: 'hero', name: 'Asymmetric collage', brief: 'Headline with three overlapping images at different scales and offsets. Lifestyle, florists, studios.' },
  { id: 'hero-poster-grid', category: 'hero', name: 'Poster grid', brief: 'Bordered grid cells like a print poster: headline cell, image cell, info cells. Brutalist, Swiss, events.' },
  { id: 'hero-dark-glow', category: 'hero', name: 'Dark glow', brief: 'Dark canvas with soft radial colour glows behind a centred headline and a glass card. AI, tech, nightlife.' },
  { id: 'hero-local-info', category: 'hero', name: 'Local business info', brief: 'Headline and image plus an inset card with today\'s hours, address and a call/book button. Cafes, salons, clinics.' },

  // proof
  { id: 'proof-logo-strip', category: 'proof', name: 'Logo strip', brief: 'Quiet row of client or press wordmarks with a small label.' },
  { id: 'proof-stats-band', category: 'proof', name: 'Stats band', brief: 'Three or four big numerals with short labels, divided by rules.' },
  { id: 'proof-press-quotes', category: 'proof', name: 'Press quotes', brief: 'Short pull quotes attributed to publications, set in the display face.' },

  // features
  { id: 'features-bento-grid', category: 'features', name: 'Bento grid', brief: 'Mixed-size tiles, one large feature tile with image, smaller text tiles. Products and services overview.' },
  { id: 'features-numbered-editorial', category: 'features', name: 'Numbered editorial', brief: 'Large 01/02/03 numerals, title and paragraph per item, separated by rules. Services, philosophy.' },
  { id: 'features-alternating-rows', category: 'features', name: 'Alternating rows', brief: 'Image and text rows that zigzag left/right. Detailed service or product explanations.' },
  { id: 'features-icon-grid', category: 'features', name: 'Icon grid', brief: 'Three or four columns of inline-SVG icon, title, short text. Compact benefits.' },
  { id: 'features-sticky-scroll', category: 'features', name: 'Sticky title list', brief: 'Section title sticks on the left while a list of items scrolls on the right. Long-form capabilities.' },

  // story
  { id: 'story-manifesto', category: 'story', name: 'Manifesto', brief: 'One very large paragraph of display text with a few emphasised words. Brand belief, about intro.' },
  { id: 'story-founder-split', category: 'story', name: 'Founder split', brief: 'Portrait image beside a personal quote, name and role, and a short story paragraph.' },
  { id: 'story-timeline', category: 'story', name: 'Timeline', brief: 'Years down a vertical rule with milestones. Heritage, history, growth.' },

  // showcase
  { id: 'showcase-masonry-gallery', category: 'showcase', name: 'Masonry gallery', brief: 'Multi-column image gallery with captions on hover/focus. Portfolios, food, interiors.' },
  { id: 'showcase-horizontal-scroll', category: 'showcase', name: 'Horizontal scroller', brief: 'Scroll-snap row of tall cards that runs off the edge. Collections, rooms, projects.' },
  { id: 'showcase-project-list', category: 'showcase', name: 'Project list', brief: 'Big text rows (title, discipline, year) with an image preview that appears on hover. Agencies, architects.' },
  { id: 'showcase-product-cards', category: 'showcase', name: 'Product cards', brief: 'Grid of product cards with image, name, short note and price. Shops, bakeries, menus with photos.' },

  // pricing
  { id: 'pricing-three-tier', category: 'pricing', name: 'Three tiers', brief: 'Three plan cards, the middle one emphasised, feature checklists. SaaS, memberships.' },
  { id: 'pricing-menu-list', category: 'pricing', name: 'Menu list', brief: 'Restaurant-style menu with dotted leaders between name and price, grouped by course. Food and drink.' },
  { id: 'pricing-service-table', category: 'pricing', name: 'Service table', brief: 'Services with duration and price in clean rows, grouped. Salons, clinics, studios.' },
  { id: 'pricing-single-offer', category: 'pricing', name: 'Single offer', brief: 'One price, what is included, one CTA, with a guarantee line. Courses, single products, packages.' },

  // testimonial
  { id: 'testimonial-giant-quote', category: 'testimonial', name: 'Giant quote', brief: 'One testimonial in very large display type with attribution. Strongest single proof.' },
  { id: 'testimonial-card-wall', category: 'testimonial', name: 'Card wall', brief: 'Masonry of short review cards with names and optional star ratings.' },
  { id: 'testimonial-marquee', category: 'testimonial', name: 'Marquee', brief: 'Two rows of review chips scrolling in opposite directions; pauses on hover and for reduced motion.' },

  // team
  { id: 'team-portrait-grid', category: 'team', name: 'Portrait grid', brief: 'Portraits with name and role, consistent crop. Staff, practitioners, partners.' },

  // process
  { id: 'process-steps', category: 'process', name: 'Steps', brief: 'Three to five numbered steps along a connecting line. How it works, booking flow.' },

  // faq
  { id: 'faq-accordion', category: 'faq', name: 'Accordion', brief: 'Native details/summary list with animated marker. Any business.' },
  { id: 'faq-two-column', category: 'faq', name: 'Two-column', brief: 'Section intro and contact prompt on the left, open Q&A pairs on the right.' },

  // cta
  { id: 'cta-big-type', category: 'cta', name: 'Big type band', brief: 'Full-width coloured band with a huge line and one button. End-of-page push.' },
  { id: 'cta-split-image', category: 'cta', name: 'Split image', brief: 'Image half and message half with CTA. Booking, visiting, enquiring.' },
  { id: 'cta-newsletter', category: 'cta', name: 'Newsletter', brief: 'Short pitch with an inline email field and button, with privacy note.' },
  { id: 'cta-booking-card', category: 'cta', name: 'Booking card', brief: 'Raised card with hours, location and two actions (book, call). Appointment businesses.' },

  // contact
  { id: 'contact-visit-details', category: 'contact', name: 'Visit details', brief: 'Address, hours table, phone and email beside a map-style image. Physical locations.' },
  { id: 'contact-form-split', category: 'contact', name: 'Form split', brief: 'Intro and direct contact details on one side, labelled form on the other.' },
  { id: 'contact-minimal', category: 'contact', name: 'Minimal', brief: 'Large email address as the headline, a few details beneath. Studios and freelancers.' },

  // footer
  { id: 'footer-columns', category: 'footer', name: 'Columns', brief: 'Brand blurb plus three or four link columns and a legal row.' },
  { id: 'footer-big-wordmark', category: 'footer', name: 'Big wordmark', brief: 'Huge brand name spanning the width at the bottom, links above. Memorable sign-off.' },
  { id: 'footer-minimal-line', category: 'footer', name: 'Minimal line', brief: 'Single row: name, a few links, copyright. One-pagers.' },
  { id: 'footer-newsletter-dark', category: 'footer', name: 'Newsletter footer', brief: 'Inverted footer with signup form, links and social.' },
];

export function getSectionBrief(id: string): SectionBrief | undefined {
  return SECTION_CATALOG.find((s) => s.id === id);
}
