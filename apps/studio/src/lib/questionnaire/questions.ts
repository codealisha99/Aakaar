export type QuestionInputType =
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
    id: 'q_business_overview',
    order: 1,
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
    minLength: 10,
  },
  {
    id: 'q_unique_value',
    order: 2,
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
    minLength: 8,
  },
  {
    id: 'q_target_audience',
    order: 3,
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
    order: 4,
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
    order: 5,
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
    order: 6,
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
    order: 7,
    title: 'Where can customers find or contact you?',
    description:
      'Share only the details you want displayed on your website. Leave anything blank if you prefer not to share it yet.',
    inputType: 'contact_group',
    required: false,
    skippable: true,
    voiceSupported: true,
  },
  {
    id: 'q_business_materials',
    order: 8,
    title: 'Do you have anything that shows us your business?',
    description:
      'Upload photos, PDFs, menus, catalogues, brochures, or short videos — or paste links to your social pages.',
    inputType: 'file_upload_links',
    required: false,
    skippable: true,
    voiceSupported: false,
  },
  {
    id: 'q_visual_style',
    order: 9,
    title: 'What kind of look and feeling do you like?',
    description:
      'Choose the mood that feels closest to your business, and optionally share links to websites you admire.',
    inputType: 'style_preferences',
    required: false,
    skippable: true,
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
    order: 10,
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
