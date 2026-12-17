/** A Google Fonts family the preset loads. */
export interface FontSpec {
  family: string;
  /** Fallback stack appended after the family. */
  fallback: string;
  weights: number[];
  italic?: boolean;
}

export interface PresetColors {
  bg: string;
  surface: string;
  surface2: string;
  ink: string;
  inkMuted: string;
  line: string;
  primary: string;
  onPrimary: string;
  accent: string;
  onAccent: string;
}

/** Abstract art direction used for generated stand-in imagery when no photos exist. */
export type ArtStyle =
  | 'paper-shapes'
  | 'soft-gradient'
  | 'geometric-blocks'
  | 'organic-blobs'
  | 'contour-lines'
  | 'halftone'
  | 'glow-orbs'
  | 'ink-wash';

export type SectionCategory =
  | 'nav'
  | 'hero'
  | 'proof'
  | 'features'
  | 'story'
  | 'showcase'
  | 'pricing'
  | 'testimonial'
  | 'team'
  | 'process'
  | 'faq'
  | 'cta'
  | 'contact'
  | 'footer';

export interface StylePreset {
  id: string;
  name: string;
  /** One line a designer would say out loud. */
  summary: string;
  mood: string[];
  bestFor: string[];
  avoidFor: string[];
  scheme: 'light' | 'dark';
  fonts: { display: FontSpec; body: FontSpec; mono?: FontSpec };
  colors: PresetColors;
  type: {
    /** Body size in rem. */
    base: number;
    /** Modular scale ratio applied to headings. */
    ratio: number;
    displayWeight: number;
    displayTracking: string;
    displayLeading: number;
    displayTransform: 'none' | 'uppercase';
    displayStyle: 'normal' | 'italic';
    bodyLeading: number;
  };
  shape: {
    radius: string;
    radiusLg: string;
    buttonRadius: string;
    borderWidth: string;
    shadow: string;
  };
  space: {
    section: string;
    container: string;
    gutter: string;
  };
  motion: {
    ease: string;
    duration: string;
    /** How things move, in words, for the builder. */
    character: string;
  };
  imagery: {
    art: ArtStyle;
    /** Photo direction when the business has or sources photography. */
    photoDirection: string;
    treatment: string;
  };
  /** Distinctive moves that make this preset recognisable. */
  signatures: string[];
  rules: { do: string[]; dont: string[] };
  /** Recommended section variant ids, best first, per category. */
  sections: Partial<Record<SectionCategory, string[]>>;
}
