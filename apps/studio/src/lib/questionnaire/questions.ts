/** Interface language of the discovery flow. */
export type Locale = 'en' | 'hi';

export type QuestionInputType =
  | 'business_identity'
  | 'textarea_voice'
  | 'multi_select_text'
  | 'multi_select'
  | 'structured_offerings'
  | 'contact_group'
  | 'file_upload_links'
  | 'style_preferences';

export interface QuestionOption {
  id: string;
  label: string;
  hint?: string;
}

export interface DiscoveryQuestion {
  id:
    | 'q_business_identity'
    | 'q_business_overview'
    | 'q_unique_value'
    | 'q_target_audience'
    | 'q_website_goals'
    | 'q_products_services'
    | 'q_brand_story'
    | 'q_contact_details'
    | 'q_business_materials'
    | 'q_visual_style'
    | 'q_additional_notes';
  order: number;
  /** Short chapter label shown in the progress rail */
  section: string;
  title: string;
  description: string;
  inputType: QuestionInputType;
  required: boolean;
  skippable: boolean;
  voiceSupported: boolean;
  placeholder?: string;
  examples?: string[];
  options?: QuestionOption[];
  minLength?: number;
}

export const DISCOVERY_QUESTIONS: readonly DiscoveryQuestion[] = [
  {
    id: 'q_business_identity',
    order: 1,
    section: 'Name',
    title: 'First, what is your business called?',
    description:
      'Your business name and the kind of business it is. We use these exactly as you write them — never invented.',
    inputType: 'business_identity',
    required: true,
    skippable: false,
    voiceSupported: false,
  },
  {
    id: 'q_business_overview',
    order: 2,
    section: 'About',
    title: 'Tell us about your business.',
    description:
      'What do you do? What do you sell? Share anything in your own words — no special wording needed.',
    inputType: 'textarea_voice',
    required: true,
    skippable: false,
    voiceSupported: true,
    placeholder:
      'For example: We run a neighbourhood sourdough bakery in Mysuru, baking fresh loaves, croissants, and custom celebration cakes every morning...',
    examples: [
      'A family-owned dental clinic focused on gentle care',
      'An independent interior design studio for homes and cafes',
      'A local organic spice and tea shop shipping across India',
    ],
    minLength: 30,
  },
  {
    id: 'q_unique_value',
    order: 3,
    section: 'What sets you apart',
    title: 'What makes your business special?',
    description:
      'What makes your products, service, or approach different from others in your area?',
    inputType: 'textarea_voice',
    required: true,
    skippable: false,
    voiceSupported: true,
    placeholder:
      'For example: Everything is fermented for 36 hours using stone-ground flour, and we know most of our regular customers by name...',
    examples: [
      'Same-day personal support from the founder',
      'Handmade in small batches using regional ingredients',
      'Transparent upfront pricing with zero hidden fees',
    ],
    minLength: 15,
  },
  {
    id: 'q_target_audience',
    order: 4,
    section: 'Customers',
    title: 'Who usually buys from you?',
    description:
      'Select the kinds of customers you serve most, and add any details about who you want to reach.',
    inputType: 'multi_select_text',
    required: true,
    skippable: false,
    voiceSupported: true,
    placeholder: 'Tell us a bit more about your typical customers (optional)...',
    options: [
      { id: 'local_families', label: 'Local families & neighbours' },
      { id: 'working_professionals', label: 'Working professionals' },
      { id: 'businesses_b2b', label: 'Other businesses (B2B)' },
      { id: 'celebrations_events', label: 'Celebrations & special events' },
      { id: 'tourists_visitors', label: 'Tourists & city visitors' },
      { id: 'online_buyers', label: 'Online shoppers across the country' },
    ],
  },
  {
    id: 'q_website_goals',
    order: 5,
    section: 'Website goals',
    title: 'What would you like people to do when they visit your website?',
    description: 'Pick one or more actions that matter most for your business.',
    inputType: 'multi_select',
    required: true,
    skippable: false,
    voiceSupported: false,
    placeholder: 'Any other goal? (optional)',
    options: [
      { id: 'contact_message', label: 'Contact or message us', hint: 'Enquiry form, WhatsApp, or phone' },
      { id: 'book_appointment', label: 'Book an appointment or table', hint: 'Reserve a time slot' },
      { id: 'explore_services', label: 'Explore our services & pricing', hint: 'Clear menus or packages' },
      { id: 'purchase_products', label: 'Order or purchase products', hint: 'Browse catalogue & buy' },
      { id: 'visit_store', label: 'Visit our store or location', hint: 'Directions, hours & map' },
      { id: 'learn_story', label: 'Read our story & trust us', hint: 'Background, values & reviews' },
    ],
  },
  {
    id: 'q_products_services',
    order: 6,
    section: 'Offerings',
    title: 'Tell us about your products or services.',
    description:
      'Add your main offerings, packages, or menu items below — or describe them in your own words.',
    inputType: 'structured_offerings',
    required: true,
    skippable: false,
    voiceSupported: true,
    placeholder: 'Or describe your offerings, packages, and price ranges in plain words...',
  },
  {
    id: 'q_brand_story',
    order: 7,
    section: 'Story',
    title: 'Tell us the story behind your business.',
    description:
      'How did it start? Why did you start it? Sharing your story helps visitors connect with the people behind the work.',
    inputType: 'textarea_voice',
    required: false,
    skippable: true,
    voiceSupported: true,
    placeholder:
      'For example: We started baking out of a home kitchen in 2019 for friends and neighbours before opening our first storefront...',
  },
  {
    id: 'q_contact_details',
    order: 8,
    section: 'Contact',
    title: 'Where can customers find or contact you?',
    description:
      'Visitors need at least one way to reach you — a phone/WhatsApp number or an email. Everything here is shown on your website exactly as you type it.',
    inputType: 'contact_group',
    required: true,
    skippable: false,
    voiceSupported: true,
  },
  {
    id: 'q_business_materials',
    order: 9,
    section: 'Photos & logo',
    title: 'Show us your business.',
    description:
      'Upload at least one real photo or your logo — your website will be built around them, not stock images. Menus, brochures, and links to your social pages help too.',
    inputType: 'file_upload_links',
    required: true,
    skippable: false,
    voiceSupported: false,
  },
  {
    id: 'q_visual_style',
    order: 10,
    section: 'Look & feel',
    title: 'What kind of look and feeling do you like?',
    description:
      'Pick at least one mood that feels like your business. Optionally share colours you love or websites you admire.',
    inputType: 'style_preferences',
    required: true,
    skippable: false,
    voiceSupported: true,
    options: [
      { id: 'warm_welcoming', label: 'Warm & welcoming', hint: 'Soft tones, approachable, personal' },
      { id: 'clean_modern', label: 'Clean & modern', hint: 'Crisp spacing, clear, contemporary' },
      { id: 'classic_timeless', label: 'Classic & timeless', hint: 'Editorial, refined, trustworthy' },
      { id: 'bold_expressive', label: 'Bold & expressive', hint: 'Strong contrast, memorable' },
      { id: 'calm_minimal', label: 'Calm & minimal', hint: 'Quiet, airy, understated' },
    ],
    placeholder: 'Describe any colours, fonts, or feelings you prefer (optional)...',
  },
  {
    id: 'q_additional_notes',
    order: 11,
    section: 'Final notes',
    title: 'Is there anything else we should know?',
    description:
      'Share any special requests, things to avoid, languages you serve, or details we have not asked about yet.',
    inputType: 'textarea_voice',
    required: false,
    skippable: true,
    voiceSupported: true,
    placeholder:
      'For example: Please do not invent opening hours, and make sure our menu prices are easy to read on mobile phones...',
  },
] as const;

export type DiscoveryQuestionId = (typeof DISCOVERY_QUESTIONS)[number]['id'];
