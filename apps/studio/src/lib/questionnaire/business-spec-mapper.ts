import type {
  BusinessIdentityConfirmations,
  QuestionnaireState,
} from './questionnaire-state';
import { DISCOVERY_QUESTIONS, type DiscoveryQuestionId } from './questions';

export type ProvenanceTag = 'owner_confirmed' | 'unconfirmed' | 'skipped';

export interface BusinessSpecificationDraft {
  version: 1;
  sessionId: string;
  capturedAt: string;
  businessIdentity: {
    businessNameRaw?: string;
    industryRaw?: string;
    overviewRaw?: string;
    uniqueValueRaw?: string;
    brandStoryRaw?: string;
    provenance: ProvenanceTag;
  };
  audience: {
    selectedSegments: string[];
    notesRaw?: string;
    provenance: ProvenanceTag;
  };
  websiteObjectives: {
    selectedGoals: string[];
    notesRaw?: string;
    provenance: ProvenanceTag;
  };
  productsAndServices: {
    items: Array<{ name: string; price?: string; description?: string }>;
    notesRaw?: string;
    provenance: ProvenanceTag;
  };
  contactInformation: {
    location?: string;
    phone?: string;
    email?: string;
    websiteOrSocial?: string;
    hoursNote?: string;
    notesRaw?: string;
    provenance: ProvenanceTag;
  };
  visualPreferences: {
    selectedStyles: string[];
    notesRaw?: string;
    referenceLinks: string[];
    provenance: ProvenanceTag;
  };
  uploadedAssetReferences: Array<{
    id: string;
    name: string;
    mimeType: string;
    sizeBytes: number;
    category: string;
    url: string;
    role: 'logo' | 'photo' | 'document';
    r2ObjectKey?: string;
    width?: number;
    height?: number;
  }>;
  externalLinks: string[];
  additionalCustomerRequirements?: string;
  unknownAndSkippedQuestions: DiscoveryQuestionId[];
}

/**
 * Matches @aakaar/shared BusinessSpecificationSchema without inventing fields.
 */
export interface NormalizedBusinessSpecification {
  businessName: string;
  industry: string;
  tagline?: string;
  description: string;
  targetAudience: string;
  brandTone: string;
  productsOrServices: Array<{
    name: string;
    description: string;
    price?: string;
  }>;
  pagesRequested: string[];
  contactInfo?: {
    email?: string;
    phone?: string;
    address?: string;
    hours?: string;
  };
  constraints?: string[];
  brandIdentity?: Record<string, unknown>;
  audienceProfile?: Record<string, unknown>;
  catalogue?: Record<string, unknown>;
  objectives?: Record<string, unknown>;
  designPreferences?: Record<string, unknown>;
  assets?: Record<string, unknown>;
  displayRules?: Record<string, unknown>;
  rawQuestionnaireAnswers?: Record<string, unknown>;
}

export type MissingConfirmationField =
  | 'businessName'
  | 'industry'
  | 'description'
  | 'targetAudience'
  | 'brandTone'
  | 'productsOrServices';

export type NormalizationResult =
  | {
      ready: true;
      businessSpec: NormalizedBusinessSpecification;
      draft: BusinessSpecificationDraft;
      missingFields: [];
    }
  | {
      ready: false;
      businessSpec: null;
      draft: BusinessSpecificationDraft;
      missingFields: MissingConfirmationField[];
    };

function resolveOptionLabels(
  questionId: DiscoveryQuestionId,
  selectedIds: string[]
): string[] {
  const q = DISCOVERY_QUESTIONS.find((item) => item.id === questionId);
  if (!q?.options) return selectedIds;
  return selectedIds.map(
    (id) => q.options!.find((opt) => opt.id === id)?.label ?? id
  );
}

/**
 * Maps preserved customer answers into a raw BusinessSpecificationDraft
 * without rewriting or inventing any business information.
 */
export function mapQuestionnaireToBusinessSpecDraft(
  state: QuestionnaireState
): BusinessSpecificationDraft {
  const a = state.answers;
  const isSkipped = (id: DiscoveryQuestionId): boolean => state.skippedIds.includes(id);

  return {
    version: 1,
    sessionId: state.sessionId,
    capturedAt: new Date().toISOString(),
    businessIdentity: {
      businessNameRaw: a.q_business_identity?.identity?.businessName,
      industryRaw: a.q_business_identity?.identity?.industry,
      overviewRaw: a.q_business_overview?.text,
      uniqueValueRaw: a.q_unique_value?.text,
      brandStoryRaw: a.q_brand_story?.text,
      provenance: a.q_business_overview?.text ? 'owner_confirmed' : 'unconfirmed',
    },
    audience: {
      selectedSegments: a.q_target_audience?.selectedOptions ?? [],
      notesRaw: a.q_target_audience?.text,
      provenance:
        (a.q_target_audience?.selectedOptions?.length ?? 0) > 0 ||
        Boolean(a.q_target_audience?.text)
          ? 'owner_confirmed'
          : 'unconfirmed',
    },
    websiteObjectives: {
      selectedGoals: a.q_website_goals?.selectedOptions ?? [],
      notesRaw: a.q_website_goals?.text,
      provenance:
        (a.q_website_goals?.selectedOptions?.length ?? 0) > 0 ||
        Boolean(a.q_website_goals?.text)
          ? 'owner_confirmed'
          : 'unconfirmed',
    },
    productsAndServices: {
      items: (a.q_products_services?.offerings ?? []).map((item) => ({
        name: item.name,
        ...(item.price ? { price: item.price } : {}),
        ...(item.description ? { description: item.description } : {}),
      })),
      notesRaw: a.q_products_services?.text,
      provenance:
        (a.q_products_services?.offerings?.length ?? 0) > 0 ||
        Boolean(a.q_products_services?.text)
          ? 'owner_confirmed'
          : 'unconfirmed',
    },
    contactInformation: {
      ...(a.q_contact_details?.contact ?? {}),
      ...(a.q_contact_details?.text ? { notesRaw: a.q_contact_details.text } : {}),
      provenance: isSkipped('q_contact_details')
        ? 'skipped'
        : a.q_contact_details?.contact || a.q_contact_details?.text
          ? 'owner_confirmed'
          : 'unconfirmed',
    },
    visualPreferences: {
      selectedStyles: a.q_visual_style?.selectedOptions ?? [],
      notesRaw: a.q_visual_style?.text,
      referenceLinks: a.q_visual_style?.links ?? [],
      provenance: isSkipped('q_visual_style')
        ? 'skipped'
        : (a.q_visual_style?.selectedOptions?.length ?? 0) > 0 ||
            Boolean(a.q_visual_style?.text) ||
            (a.q_visual_style?.links?.length ?? 0) > 0
          ? 'owner_confirmed'
          : 'unconfirmed',
    },
    // Only files that reached the server can be used by the website builder.
    uploadedAssetReferences: (a.q_business_materials?.files ?? [])
      .filter((f) => f.uploadStatus === 'uploaded' && f.url)
      .map((f) => ({
        id: f.id,
        name: f.name,
        mimeType: f.mimeType,
        sizeBytes: f.sizeBytes,
        category: f.category,
        url: f.url!,
        role: f.role ?? (f.category === 'image' ? 'photo' : 'document'),
        ...(f.r2ObjectKey ? { r2ObjectKey: f.r2ObjectKey } : {}),
        ...(f.width && f.height ? { width: f.width, height: f.height } : {}),
      })),
    externalLinks: a.q_business_materials?.links ?? [],
    ...(a.q_additional_notes?.text
      ? { additionalCustomerRequirements: a.q_additional_notes.text }
      : {}),
    unknownAndSkippedQuestions: [...state.skippedIds],
  };
}

/**
 * Explicit normalization layer between questionnaire answers and @aakaar/shared BusinessSpecificationSchema.
 * Never fabricates business names, industries, offerings, or tone; reports missing mandatory fields explicitly.
 */
export function normalizeToBusinessSpecification(
  state: QuestionnaireState,
  overrideConfirmations?: BusinessIdentityConfirmations
): NormalizationResult {
  const draft = mapQuestionnaireToBusinessSpecDraft(state);
  const conf = {
    ...state.confirmations,
    ...overrideConfirmations,
  };
  const a = state.answers;
  const missingFields: MissingConfirmationField[] = [];

  const identity = a.q_business_identity?.identity;
  const businessName = conf.businessName?.trim() || identity?.businessName?.trim() || '';
  if (!businessName) missingFields.push('businessName');

  const industry = conf.industry?.trim() || identity?.industry?.trim() || '';
  if (!industry) missingFields.push('industry');

  const descriptionParts = [
    a.q_business_overview?.text?.trim(),
    a.q_unique_value?.text?.trim(),
  ].filter(Boolean);
  const description = descriptionParts.join(' — ');
  if (!description) missingFields.push('description');

  const audienceLabels = resolveOptionLabels(
    'q_target_audience',
    a.q_target_audience?.selectedOptions ?? []
  );
  const targetAudience = [
    ...audienceLabels,
    a.q_target_audience?.text?.trim(),
  ]
    .filter(Boolean)
    .join('; ');
  if (!targetAudience) missingFields.push('targetAudience');

  const styleLabels = resolveOptionLabels(
    'q_visual_style',
    a.q_visual_style?.selectedOptions ?? []
  );
  const brandTone = [
    conf.brandTone?.trim(),
    ...styleLabels,
    a.q_visual_style?.text?.trim(),
  ]
    .filter(Boolean)
    .join(', ');
  if (!brandTone) missingFields.push('brandTone');

  const offeringsNotes = a.q_products_services?.text?.trim();
  const normalizedOfferings = (a.q_products_services?.offerings ?? [])
    .filter((item) => item.name.trim().length > 0)
    .map((item) => ({
      name: item.name.trim(),
      description: item.description?.trim() || offeringsNotes || item.name.trim(),
      ...(item.price?.trim() ? { price: item.price.trim() } : {}),
    }));

  if (normalizedOfferings.length === 0) {
    missingFields.push('productsOrServices');
  }

  if (missingFields.length > 0) {
    return {
      ready: false,
      businessSpec: null,
      draft,
      missingFields,
    };
  }

  const contact = a.q_contact_details?.contact;
  const hasContactInfo = Boolean(
    contact?.email?.trim() ||
      contact?.phone?.trim() ||
      contact?.location?.trim() ||
      contact?.hoursNote?.trim()
  );

  const rawQuestionnaireAnswers: Record<string, unknown> = {};
  for (const q of DISCOVERY_QUESTIONS) {
    const ans = state.answers[q.id];
    const skipped = state.skippedIds.includes(q.id);
    rawQuestionnaireAnswers[q.id] = {
      questionId: q.id,
      title: q.title,
      skipped,
      provenance: skipped ? 'skipped' : ans ? 'owner_confirmed' : 'unconfirmed',
      answer: ans
        ? {
            ...ans,
            ...(ans.files
              ? {
                  files: ans.files.map(({ file: _file, previewUrl: _preview, ...meta }) => meta),
                }
              : {}),
          }
        : null,
    };
  }

  const businessSpec: NormalizedBusinessSpecification = {
    businessName,
    industry,
    description,
    targetAudience,
    brandTone,
    productsOrServices: normalizedOfferings,
    pagesRequested: ['home'],
    ...(hasContactInfo
      ? {
          contactInfo: {
            ...(contact?.email?.trim() ? { email: contact.email.trim() } : {}),
            ...(contact?.phone?.trim() ? { phone: contact.phone.trim() } : {}),
            ...(contact?.location?.trim() ? { address: contact.location.trim() } : {}),
            ...(contact?.hoursNote?.trim() ? { hours: contact.hoursNote.trim() } : {}),
          },
        }
      : {}),
    ...(a.q_additional_notes?.text?.trim()
      ? { constraints: [a.q_additional_notes.text.trim()] }
      : {}),
    brandIdentity: {
      ...draft.businessIdentity,
      uniqueValueRaw: a.q_unique_value?.text,
      brandStoryRaw: a.q_brand_story?.text,
    },
    audienceProfile: { ...draft.audience },
    catalogue: { ...draft.productsAndServices },
    objectives: { ...draft.websiteObjectives },
    designPreferences: { ...draft.visualPreferences },
    assets: {
      uploadedAssetReferences: draft.uploadedAssetReferences,
      externalLinks: draft.externalLinks,
    },
    displayRules: {
      doNotInventContactDetails: true,
      doNotInventOpeningHours: true,
      unknownAndSkippedQuestions: draft.unknownAndSkippedQuestions,
    },
    rawQuestionnaireAnswers,
  };

  return {
    ready: true,
    businessSpec,
    draft,
    missingFields: [],
  };
}
