import {
  DISCOVERY_QUESTIONS,
  type DiscoveryQuestion,
  type DiscoveryQuestionId,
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
  /** Ephemeral client-side File reference for future R2 upload; not persisted across page reloads */
  file?: File;
  previewUrl?: string;
  /** Placeholder key for future Cloudflare R2 upload integration */
  r2ObjectKey?: string;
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
  const kept = materials.files.filter((f) => typeof File !== 'undefined' && f.file instanceof File);
  if (kept.length === materials.files.length) return state;
  return {
    ...state,
    answers: { ...state.answers, q_business_materials: { ...materials, files: kept } },
  };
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

function validateLinks(links: string[] | undefined): string | null {
  const bad = (links ?? []).find((link) => !isValidLink(link));
  return bad ? `"${bad}" doesn't look like a web address. Please check or remove it.` : null;
}

/**
 * Returns a friendly message when the answer cannot be accepted, otherwise null.
 * Format checks (email, phone, links) apply to every question; presence checks only to required ones.
 */
export function validateQuestionAnswer(
  question: DiscoveryQuestion,
  answer: QuestionAnswer | undefined
): string | null {
  const required = question.required;

  switch (question.inputType) {
    case 'business_identity': {
      const name = answer?.identity?.businessName?.trim() ?? '';
      const industry = answer?.identity?.industry?.trim() ?? '';
      if (required && !name) return 'Please enter your business name.';
      if (name && name.length < 2) return 'Your business name looks too short.';
      if (required && !industry) return 'Please tell us what kind of business it is (e.g. Bakery).';
      return null;
    }
    case 'textarea_voice': {
      const length = trimmedLength(answer?.text);
      if (!required) return null;
      if (length === 0) return 'Please share a brief response before continuing.';
      if (question.minLength && length < question.minLength) {
        return `Please add a few more words (at least ${question.minLength} characters — you have ${length}).`;
      }
      return null;
    }
    case 'multi_select_text': {
      const hasSelection = (answer?.selectedOptions?.length ?? 0) > 0;
      if (required && !hasSelection && trimmedLength(answer?.text) === 0) {
        return 'Please select at least one option or describe your customers.';
      }
      return null;
    }
    case 'multi_select': {
      const hasSelection = (answer?.selectedOptions?.length ?? 0) > 0;
      if (required && !hasSelection && trimmedLength(answer?.text) === 0) {
        return 'Please choose at least one goal for your website.';
      }
      return null;
    }
    case 'structured_offerings': {
      const rows = answer?.offerings ?? [];
      const unnamed = rows.find(
        (item) => !item.name.trim() && (trimmedLength(item.price) > 0 || trimmedLength(item.description) > 0)
      );
      if (unnamed) return 'One of your items has a price or description but no name. Please name it or remove it.';
      const named = rows.filter((item) => item.name.trim().length > 0);
      if (required && named.length === 0) {
        return 'Please add at least one product or service with a name.';
      }
      return null;
    }
    case 'contact_group': {
      const phone = answer?.contact?.phone?.trim() ?? '';
      const email = answer?.contact?.email?.trim() ?? '';
      if (phone && !isValidPhone(phone)) return 'Please check the phone number — it should have 7 to 15 digits.';
      if (email && !isValidEmail(email)) return 'Please check the email address — it looks incomplete.';
      if (required && !phone && !email) {
        return 'Please add a phone/WhatsApp number or an email so customers can reach you.';
      }
      return null;
    }
    case 'file_upload_links': {
      const linkError = validateLinks(answer?.links);
      if (linkError) return linkError;
      const images = (answer?.files ?? []).filter((file) => file.category === 'image');
      if (required && images.length === 0) {
        return 'Please upload at least one photo or your logo (JPG, PNG, WebP or SVG).';
      }
      return null;
    }
    case 'style_preferences': {
      const linkError = validateLinks(answer?.links);
      if (linkError) return linkError;
      const hasSelection = (answer?.selectedOptions?.length ?? 0) > 0;
      if (required && !hasSelection) return 'Please pick at least one mood for your website.';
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
