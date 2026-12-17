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

export interface QuestionAnswer {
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
}

/**
 * Persistence boundary ready for future Cloudflare Workers + Hono + Better Auth + Neon PostgreSQL.
 * Avoids conflicting localStorage persistence.
 */
export interface QuestionnairePersistenceAdapter {
  readonly isDurable: boolean;
  saveDraft(state: QuestionnaireState): Promise<{ savedAt: string }>;
  loadDraft(sessionId: string): Promise<QuestionnaireState | null>;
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
  };
}

export function validateQuestionAnswer(
  question: DiscoveryQuestion,
  answer: QuestionAnswer | undefined
): string | null {
  if (!question.required) {
    return null;
  }

  switch (question.inputType) {
    case 'textarea_voice': {
      const text = answer?.text?.trim() ?? '';
      if (!text) {
        return 'Please share a brief response before continuing.';
      }
      if (question.minLength && text.length < question.minLength) {
        return `Please add a few more words (at least ${question.minLength} characters).`;
      }
      return null;
    }
    case 'multi_select_text': {
      const hasSelection = (answer?.selectedOptions?.length ?? 0) > 0;
      const hasText = (answer?.text?.trim().length ?? 0) > 0;
      if (!hasSelection && !hasText) {
        return 'Please select at least one option or describe your customers.';
      }
      return null;
    }
    case 'multi_select': {
      const hasSelection = (answer?.selectedOptions?.length ?? 0) > 0;
      const hasText = (answer?.text?.trim().length ?? 0) > 0;
      if (!hasSelection && !hasText) {
        return 'Please choose at least one goal for your website.';
      }
      return null;
    }
    case 'structured_offerings': {
      const validOfferings = (answer?.offerings ?? []).filter(
        (item) => item.name.trim().length > 0
      );
      const hasText = (answer?.text?.trim().length ?? 0) > 0;
      if (validOfferings.length === 0 && !hasText) {
        return 'Please add at least one product or service, or describe what you offer.';
      }
      return null;
    }
    default:
      return null;
  }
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
  const percentage = state.completed
    ? 100
    : Math.round((currentStep / Math.max(1, totalSteps)) * 100);
  const answeredCount = questions.filter((q) => Boolean(state.answers[q.id])).length;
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
      const currentAnswer = state.answers[currentQuestion.id];
      const error = validateQuestionAnswer(currentQuestion, currentAnswer);
      if (error) {
        return { ...state, validationError: error };
      }

      if (state.currentIndex >= DISCOVERY_QUESTIONS.length - 1) {
        return {
          ...state,
          validationError: null,
          completed: true,
          direction: 'forward',
        };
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
      if (!currentQuestion || !currentQuestion.skippable) {
        return state;
      }
      const nextSkipped = state.skippedIds.includes(currentQuestion.id)
        ? state.skippedIds
        : [...state.skippedIds, currentQuestion.id];

      if (state.currentIndex >= DISCOVERY_QUESTIONS.length - 1) {
        return {
          ...state,
          skippedIds: nextSkipped,
          validationError: null,
          completed: true,
          direction: 'forward',
        };
      }

      return {
        ...state,
        skippedIds: nextSkipped,
        currentIndex: state.currentIndex + 1,
        direction: 'forward',
        validationError: null,
      };
    }

    case 'GO_TO': {
      const clamped = Math.max(0, Math.min(DISCOVERY_QUESTIONS.length - 1, action.index));
      return {
        ...state,
        completed: false,
        currentIndex: clamped,
        direction: clamped >= state.currentIndex ? 'forward' : 'backward',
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
        ...action.state,
        validationError: null,
      };
    }

    default:
      return state;
  }
}
