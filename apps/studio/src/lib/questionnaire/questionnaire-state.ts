import {
  DISCOVERY_QUESTIONS,
  type DiscoveryQuestion,
  type DiscoveryQuestionId,
  type Locale,
} from './questions';

export interface OfferingItem {
  id: string;
  name: string;
  price?: string;
  description?: string;
}

export interface ContactDetailsAnswer {
  location?: string;
  phone?: string;
  email?: string;
  websiteOrSocial?: string;
  hoursNote?: string;
}

export interface UploadedMaterialItem {
  id: string;
  name: string;
  sizeBytes: number;
  mimeType: string;
  category: 'image' | 'pdf' | 'document' | 'video' | 'other';
  /** The (prepared) file bytes, kept until the upload succeeds and for local previews. */
  file?: File;
  previewUrl?: string;
  /** Storage key on the Aakaar API once uploaded (uploads/<id>/<name>). */
  r2ObjectKey?: string;
  /** Public URL the website builder uses for this file. */
  url?: string;
  uploadStatus?: 'uploading' | 'uploaded' | 'error';
  uploadError?: string;
  /** The owner's logo (at most one), otherwise a photo or document. */
  role?: 'logo' | 'photo' | 'document';
  width?: number;
  height?: number;
  /** Non-blocking quality note, e.g. a low-resolution photo. */
  qualityWarning?: string;
}

/** Uploaded images that the website can actually use. */
export function usableImages(files: UploadedMaterialItem[] | undefined): UploadedMaterialItem[] {
  return (files ?? []).filter((f) => f.category === 'image' && f.uploadStatus === 'uploaded' && Boolean(f.url));
}

export interface BusinessIdentityConfirmations {
  businessName?: string;
  industry?: string;
  brandTone?: string;
}

export interface BusinessIdentityAnswer {
  businessName?: string;
  industry?: string;
}

export interface QuestionAnswer {
  identity?: BusinessIdentityAnswer;
  text?: string;
  selectedOptions?: string[];
  offerings?: OfferingItem[];
  contact?: ContactDetailsAnswer;
  files?: UploadedMaterialItem[];
  links?: string[];
  voiceTranscriptAccepted?: boolean;
  updatedAt: string;
}

export type AnswersMap = Partial<Record<DiscoveryQuestionId, QuestionAnswer>>;

export type SaveStatus = 'idle' | 'saving' | 'saved' | 'error';

export interface QuestionnaireState {
  sessionId: string;
  currentIndex: number;
  direction: 'forward' | 'backward';
  answers: AnswersMap;
  skippedIds: DiscoveryQuestionId[];
  confirmations?: BusinessIdentityConfirmations;
  validationError: string | null;
  saveStatus: SaveStatus;
  lastSavedAt: string | null;
  completed: boolean;
  /** True while the owner edits a single answer from the review screen; Continue returns to review. */
  returnToSummary: boolean;
}

/**
 * Persistence boundary ready for future Cloudflare Workers + Hono + Better Auth + Neon PostgreSQL.
 * The browser implementation lives in indexeddb-persistence.ts (one store, no localStorage).
 */
export interface QuestionnairePersistenceAdapter {
  readonly isDurable: boolean;
  saveDraft(state: QuestionnaireState): Promise<{ savedAt: string }>;
  loadDraft(sessionId: string): Promise<QuestionnaireState | null>;
  clearDraft(sessionId: string): Promise<void>;
}

/**
 * The storable shape of a draft: transient UI fields reset, object-URL previews dropped
 * (they die with the page). File objects are kept — IndexedDB stores them natively.
 */
export function toStorableDraft(state: QuestionnaireState, savedAt: string): QuestionnaireState {
  const answers: AnswersMap = {};
  for (const [id, answer] of Object.entries(state.answers) as Array<[DiscoveryQuestionId, QuestionAnswer]>) {
    answers[id] = answer.files
      ? { ...answer, files: answer.files.map(({ previewUrl: _preview, ...file }) => file) }
      : answer;
  }
  return { ...state, answers, validationError: null, saveStatus: 'idle', lastSavedAt: savedAt };
}

/** Removes uploaded-file entries whose bytes are no longer available, so the photo requirement is re-checked honestly. */
export function dropMissingFiles(state: QuestionnaireState): QuestionnaireState {
  const materials = state.answers.q_business_materials;
  if (!materials?.files?.length) return state;
  const hasBytes = (f: UploadedMaterialItem) => typeof File !== 'undefined' && f.file instanceof File;
  const files = materials.files.flatMap((f): UploadedMaterialItem[] => {
    if (f.uploadStatus === 'uploaded' && f.url) return [f]; // lives on the server
    if (!hasBytes(f)) return []; // nothing left to upload
    // An upload interrupted by a reload must be retried by the owner.
    return [f.uploadStatus === 'uploading' ? { ...f, uploadStatus: 'error', uploadError: 'Upload was interrupted.' } : f];
  });
  const unchanged =
    files.length === materials.files.length && files.every((f, i) => f === materials.files![i]);
  if (unchanged) return state;
  return {
    ...state,
    answers: { ...state.answers, q_business_materials: { ...materials, files } },
  };
}

/** A draft safe to send to the server: no file bytes or local previews, only uploaded references. */
export function toRemoteDraft(state: QuestionnaireState): QuestionnaireState {
  const materials = state.answers.q_business_materials;
  if (!materials?.files) return toStorableDraft(state, new Date().toISOString());
  const files = materials.files
    .filter((f) => f.uploadStatus === 'uploaded' && f.url)
    .map(({ file: _file, previewUrl: _preview, ...meta }) => meta);
  return toStorableDraft(
    { ...state, answers: { ...state.answers, q_business_materials: { ...materials, files } } },
    new Date().toISOString()
  );
}

export class InMemoryQuestionnairePersistenceAdapter
  implements QuestionnairePersistenceAdapter
{
  public readonly isDurable = false;
  private readonly drafts = new Map<string, QuestionnaireState>();

  async saveDraft(state: QuestionnaireState): Promise<{ savedAt: string }> {
    const savedAt = new Date().toISOString();
    this.drafts.set(state.sessionId, {
      ...state,
      lastSavedAt: savedAt,
    });
    return { savedAt };
  }

  async loadDraft(sessionId: string): Promise<QuestionnaireState | null> {
    return this.drafts.get(sessionId) ?? null;
  }

  async clearDraft(sessionId: string): Promise<void> {
    this.drafts.delete(sessionId);
  }
}

export function createInitialQuestionnaireState(
  sessionId = 'draft_session_1',
  initial?: Partial<QuestionnaireState>
): QuestionnaireState {
  return {
    sessionId,
    currentIndex: initial?.currentIndex ?? 0,
    direction: initial?.direction ?? 'forward',
    answers: initial?.answers ?? {},
    skippedIds: initial?.skippedIds ?? [],
    confirmations: initial?.confirmations,
    validationError: null,
    saveStatus: 'idle',
    lastSavedAt: initial?.lastSavedAt ?? null,
    completed: initial?.completed ?? false,
    returnToSummary: initial?.returnToSummary ?? false,
  };
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const PHONE_ALLOWED = /^[+\d\s\-().]+$/;
const URLISH_PATTERN = /^(https?:\/\/)?[^\s.]+\.[^\s]{2,}$/i;

export function isValidEmail(value: string): boolean {
  return EMAIL_PATTERN.test(value.trim());
}

/** Accepts local or international formats: 7–15 digits with optional +, spaces, dashes, brackets. */
export function isValidPhone(value: string): boolean {
  const trimmed = value.trim();
  if (!PHONE_ALLOWED.test(trimmed)) return false;
  const digits = trimmed.replace(/\D/g, '').length;
  return digits >= 7 && digits <= 15;
}

export function isValidLink(value: string): boolean {
  return URLISH_PATTERN.test(value.trim());
}

const trimmedLength = (value: string | undefined): number => value?.trim().length ?? 0;

function validateLinks(links: string[] | undefined, M: ValidationMessages): string | null {
  const bad = (links ?? []).find((link) => !isValidLink(link));
  return bad ? M.linkInvalid(bad) : null;
}

export interface ValidationMessages {
  nameMissing: string;
  nameShort: string;
  industryMissing: string;
  textEmpty: string;
  textShort: (min: number, have: number) => string;
  audienceMissing: string;
  goalsMissing: string;
  offeringUnnamed: string;
  offeringsMissing: string;
  phoneInvalid: string;
  emailInvalid: string;
  contactMissing: string;
  uploading: string;
  uploadFailed: string;
  photoMissing: string;
  moodMissing: string;
  linkInvalid: (link: string) => string;
}

export const VALIDATION_MESSAGES: Record<Locale, ValidationMessages> = {
  en: {
    nameMissing: 'Please enter your business name.',
    nameShort: 'Your business name looks too short.',
    industryMissing: 'Please tell us what kind of business it is (e.g. Bakery).',
    textEmpty: 'Please share a brief response before continuing.',
    textShort: (min, have) => `Please add a few more words (at least ${min} characters — you have ${have}).`,
    audienceMissing: 'Please select at least one option or describe your customers.',
    goalsMissing: 'Please choose at least one goal for your website.',
    offeringUnnamed: 'One of your items has a price or description but no name. Please name it or remove it.',
    offeringsMissing: 'Please add at least one product or service with a name.',
    phoneInvalid: 'Please check the phone number — it should have 7 to 15 digits.',
    emailInvalid: 'Please check the email address — it looks incomplete.',
    contactMissing: 'Please add a phone/WhatsApp number or an email so customers can reach you.',
    uploading: 'Your photos are still uploading — one moment.',
    uploadFailed: 'Your photo didn’t upload. Tap “Retry” on it, or add another photo.',
    photoMissing: 'Please upload at least one photo or your logo (JPG, PNG, WebP or SVG).',
    moodMissing: 'Please pick at least one mood for your website.',
    linkInvalid: (link) => `"${link}" doesn't look like a web address. Please check or remove it.`,
  },
  hi: {
    nameMissing: 'कृपया अपने बिज़नेस का नाम लिखें।',
    nameShort: 'बिज़नेस का नाम बहुत छोटा लग रहा है।',
    industryMissing: 'कृपया बताइए कि यह किस तरह का बिज़नेस है (जैसे बेकरी)।',
    textEmpty: 'आगे बढ़ने से पहले कृपया थोड़ा-सा जवाब लिखें।',
    textShort: (min, have) => `कृपया थोड़ा और लिखें (कम से कम ${min} अक्षर — अभी ${have} हैं)।`,
    audienceMissing: 'कृपया कम से कम एक विकल्प चुनें या अपने ग्राहकों के बारे में लिखें।',
    goalsMissing: 'कृपया अपनी वेबसाइट के लिए कम से कम एक लक्ष्य चुनें।',
    offeringUnnamed: 'एक आइटम में कीमत या विवरण है पर नाम नहीं। कृपया नाम लिखें या उसे हटा दें।',
    offeringsMissing: 'कृपया कम से कम एक प्रोडक्ट या सर्विस का नाम जोड़ें।',
    phoneInvalid: 'कृपया फ़ोन नंबर जाँचें — इसमें 7 से 15 अंक होने चाहिए।',
    emailInvalid: 'कृपया ईमेल पता जाँचें — यह अधूरा लग रहा है।',
    contactMissing: 'ग्राहक आपसे संपर्क कर सकें, इसके लिए फ़ोन/WhatsApp नंबर या ईमेल जोड़ें।',
    uploading: 'आपकी फ़ोटो अभी अपलोड हो रही है — एक पल रुकिए।',
    uploadFailed: 'आपकी फ़ोटो अपलोड नहीं हुई। उस पर “फिर से कोशिश करें” दबाएँ या दूसरी फ़ोटो जोड़ें।',
    photoMissing: 'कृपया कम से कम एक फ़ोटो या अपना लोगो अपलोड करें (JPG, PNG, WebP या SVG)।',
    moodMissing: 'कृपया अपनी वेबसाइट के लिए कम से कम एक मूड चुनें।',
    linkInvalid: (link) => `"${link}" वेब पता नहीं लग रहा। कृपया जाँचें या हटा दें।`,
  },
};

/**
 * Returns a friendly message when the answer cannot be accepted, otherwise null.
 * Format checks (email, phone, links) apply to every question; presence checks only to required ones.
 */
export function validateQuestionAnswer(
  question: DiscoveryQuestion,
  answer: QuestionAnswer | undefined,
  locale: Locale = 'en'
): string | null {
  const required = question.required;
  const M = VALIDATION_MESSAGES[locale];

  switch (question.inputType) {
    case 'business_identity': {
      const name = answer?.identity?.businessName?.trim() ?? '';
      const industry = answer?.identity?.industry?.trim() ?? '';
      if (required && !name) return M.nameMissing;
      if (name && name.length < 2) return M.nameShort;
      if (required && !industry) return M.industryMissing;
      return null;
    }
    case 'textarea_voice': {
      const length = trimmedLength(answer?.text);
      if (!required) return null;
      if (length === 0) return M.textEmpty;
      if (question.minLength && length < question.minLength) {
        return M.textShort(question.minLength, length);
      }
      return null;
    }
    case 'multi_select_text': {
      const hasSelection = (answer?.selectedOptions?.length ?? 0) > 0;
      if (required && !hasSelection && trimmedLength(answer?.text) === 0) {
        return M.audienceMissing;
      }
      return null;
    }
    case 'multi_select': {
      const hasSelection = (answer?.selectedOptions?.length ?? 0) > 0;
      if (required && !hasSelection && trimmedLength(answer?.text) === 0) {
        return M.goalsMissing;
      }
      return null;
    }
    case 'structured_offerings': {
      const rows = answer?.offerings ?? [];
      const unnamed = rows.find(
        (item) => !item.name.trim() && (trimmedLength(item.price) > 0 || trimmedLength(item.description) > 0)
      );
      if (unnamed) return M.offeringUnnamed;
      const named = rows.filter((item) => item.name.trim().length > 0);
      if (required && named.length === 0) {
        return M.offeringsMissing;
      }
      return null;
    }
    case 'contact_group': {
      const phone = answer?.contact?.phone?.trim() ?? '';
      const email = answer?.contact?.email?.trim() ?? '';
      if (phone && !isValidPhone(phone)) return M.phoneInvalid;
      if (email && !isValidEmail(email)) return M.emailInvalid;
      if (required && !phone && !email) {
        return M.contactMissing;
      }
      return null;
    }
    case 'file_upload_links': {
      const linkError = validateLinks(answer?.links, M);
      if (linkError) return linkError;
      const files = answer?.files ?? [];
      if (files.some((f) => f.uploadStatus === 'uploading')) return M.uploading;
      if (required && usableImages(files).length === 0) {
        return files.some((f) => f.category === 'image' && f.uploadStatus === 'error')
          ? M.uploadFailed
          : M.photoMissing;
      }
      return null;
    }
    case 'style_preferences': {
      const linkError = validateLinks(answer?.links, M);
      if (linkError) return linkError;
      const hasSelection = (answer?.selectedOptions?.length ?? 0) > 0;
      if (required && !hasSelection) return M.moodMissing;
      return null;
    }
    default:
      return null;
  }
}

/** A question counts as answered only when it passes validation and holds real content. */
export function isQuestionAnswered(question: DiscoveryQuestion, answer: QuestionAnswer | undefined): boolean {
  if (!answer || validateQuestionAnswer(question, answer)) return false;
  return Boolean(
    answer.identity?.businessName?.trim() ||
      answer.text?.trim() ||
      answer.selectedOptions?.length ||
      answer.offerings?.some((item) => item.name.trim()) ||
      answer.contact?.phone?.trim() ||
      answer.contact?.email?.trim() ||
      answer.contact?.location?.trim() ||
      answer.contact?.websiteOrSocial?.trim() ||
      answer.files?.length ||
      answer.links?.length
  );
}

/** Index of the first question that blocks completion, or -1 when everything required is valid. */
export function findFirstBlockingIndex(
  answers: AnswersMap,
  questions: readonly DiscoveryQuestion[] = DISCOVERY_QUESTIONS
): number {
  return questions.findIndex((q) => validateQuestionAnswer(q, answers[q.id]) !== null);
}

export function computeQuestionnaireProgress(
  state: QuestionnaireState,
  questions: readonly DiscoveryQuestion[] = DISCOVERY_QUESTIONS
): {
  currentStep: number;
  totalSteps: number;
  percentage: number;
  answeredCount: number;
} {
  const totalSteps = questions.length;
  const currentStep = Math.min(totalSteps, state.currentIndex + 1);
  const answeredCount = questions.filter((q) => isQuestionAnswered(q, state.answers[q.id])).length;
  const percentage = state.completed
    ? 100
    : Math.round((state.currentIndex / Math.max(1, totalSteps)) * 100);
  return { currentStep, totalSteps, percentage, answeredCount };
}

export type QuestionnaireAction =
  | { type: 'SET_ANSWER'; questionId: DiscoveryQuestionId; answer: QuestionAnswer }
  | { type: 'SET_CONFIRMATIONS'; confirmations: BusinessIdentityConfirmations }
  | { type: 'NEXT' }
  | { type: 'BACK' }
  | { type: 'SKIP' }
  | { type: 'GO_TO'; index: number }
  | { type: 'SET_SAVE_STATUS'; status: SaveStatus; savedAt?: string | null }
  | { type: 'PATCH_FILE'; questionId: DiscoveryQuestionId; fileId: string; patch: Partial<UploadedMaterialItem> }
  | { type: 'RESUME'; state: QuestionnaireState };

/**
 * Completes the questionnaire only when every required answer is valid;
 * otherwise sends the owner to the first unfinished question with a clear message.
 */
function finishOrJumpToBlocking(state: QuestionnaireState): QuestionnaireState {
  const blocking = findFirstBlockingIndex(state.answers);
  if (blocking === -1) {
    return {
      ...state,
      completed: true,
      returnToSummary: false,
      direction: 'forward',
      validationError: null,
    };
  }
  const question = DISCOVERY_QUESTIONS[blocking]!;
  return {
    ...state,
    currentIndex: blocking,
    direction: blocking >= state.currentIndex ? 'forward' : 'backward',
    validationError:
      validateQuestionAnswer(question, state.answers[question.id]) ??
      'Please answer this question before finishing.',
  };
}

export function questionnaireReducer(
  state: QuestionnaireState,
  action: QuestionnaireAction
): QuestionnaireState {
  const currentQuestion = DISCOVERY_QUESTIONS[state.currentIndex];

  switch (action.type) {
    case 'SET_ANSWER': {
      const nextSkipped = state.skippedIds.filter((id) => id !== action.questionId);
      return {
        ...state,
        answers: {
          ...state.answers,
          [action.questionId]: action.answer,
        },
        skippedIds: nextSkipped,
        validationError: null,
      };
    }

    case 'PATCH_FILE': {
      // Upload results arrive asynchronously: merge into whatever the answer holds now.
      const existing = state.answers[action.questionId];
      if (!existing?.files?.some((f) => f.id === action.fileId)) return state;
      return {
        ...state,
        answers: {
          ...state.answers,
          [action.questionId]: {
            ...existing,
            files: existing.files.map((f) => (f.id === action.fileId ? { ...f, ...action.patch } : f)),
            updatedAt: new Date().toISOString(),
          },
        },
      };
    }

    case 'SET_CONFIRMATIONS': {
      return {
        ...state,
        confirmations: {
          ...state.confirmations,
          ...action.confirmations,
        },
      };
    }

    case 'NEXT': {
      if (!currentQuestion) return state;
      const error = validateQuestionAnswer(currentQuestion, state.answers[currentQuestion.id]);
      if (error) {
        return { ...state, validationError: error };
      }

      const isLast = state.currentIndex >= DISCOVERY_QUESTIONS.length - 1;
      if (isLast || state.returnToSummary) {
        return finishOrJumpToBlocking(state);
      }

      return {
        ...state,
        currentIndex: state.currentIndex + 1,
        direction: 'forward',
        validationError: null,
      };
    }

    case 'BACK': {
      if (state.completed) {
        return {
          ...state,
          completed: false,
          returnToSummary: false,
          direction: 'backward',
          validationError: null,
        };
      }
      if (state.currentIndex <= 0) return state;
      return {
        ...state,
        currentIndex: state.currentIndex - 1,
        direction: 'backward',
        validationError: null,
      };
    }

    case 'SKIP': {
      // Required questions can never be skipped.
      if (!currentQuestion || currentQuestion.required || !currentQuestion.skippable) {
        return state;
      }
      const nextSkipped = state.skippedIds.includes(currentQuestion.id)
        ? state.skippedIds
        : [...state.skippedIds, currentQuestion.id];
      const skippedState = { ...state, skippedIds: nextSkipped };

      if (state.currentIndex >= DISCOVERY_QUESTIONS.length - 1 || state.returnToSummary) {
        return finishOrJumpToBlocking(skippedState);
      }

      return {
        ...skippedState,
        currentIndex: state.currentIndex + 1,
        direction: 'forward',
        validationError: null,
      };
    }

    case 'GO_TO': {
      const requested = Math.max(0, Math.min(DISCOVERY_QUESTIONS.length - 1, action.index));
      // Never allow jumping past a question that still needs an answer.
      const blocking = findFirstBlockingIndex(state.answers);
      const target = blocking === -1 ? requested : Math.min(requested, blocking);
      return {
        ...state,
        completed: false,
        returnToSummary: state.completed || state.returnToSummary,
        currentIndex: target,
        direction: target >= state.currentIndex ? 'forward' : 'backward',
        validationError: null,
      };
    }

    case 'SET_SAVE_STATUS': {
      return {
        ...state,
        saveStatus: action.status,
        lastSavedAt: action.savedAt !== undefined ? action.savedAt : state.lastSavedAt,
      };
    }

    case 'RESUME': {
      return {
        ...createInitialQuestionnaireState(action.state.sessionId, action.state),
        validationError: null,
      };
    }

    default:
      return state;
  }
}
