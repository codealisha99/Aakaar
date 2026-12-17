import { describe, expect, it } from 'vitest';
import { BusinessSpecificationSchema } from '@aakaar/shared';
import { DISCOVERY_QUESTIONS } from '../../apps/studio/src/lib/questionnaire/questions.js';
import {
  computeQuestionnaireProgress,
  createInitialQuestionnaireState,
  InMemoryQuestionnairePersistenceAdapter,
  questionnaireReducer,
  validateQuestionAnswer,
} from '../../apps/studio/src/lib/questionnaire/questionnaire-state.js';
import {
  mapQuestionnaireToBusinessSpecDraft,
  normalizeToBusinessSpecification,
} from '../../apps/studio/src/lib/questionnaire/business-spec-mapper.js';
import { BrowserSpeechTranscriptionService } from '../../apps/studio/src/lib/questionnaire/transcription-service.js';

describe('Aakaar Questionnaire State, Validation, Voice & Contract Mapping', () => {
  it('1. defines all 10 discovery questions with stable IDs and appropriate input types', () => {
    expect(DISCOVERY_QUESTIONS).toHaveLength(10);
    const ids = DISCOVERY_QUESTIONS.map((q) => q.id);
    expect(new Set(ids).size).toBe(10);
    expect(DISCOVERY_QUESTIONS[0].inputType).toBe('textarea_voice');
    expect(DISCOVERY_QUESTIONS[2].inputType).toBe('multi_select_text');
    expect(DISCOVERY_QUESTIONS[3].inputType).toBe('multi_select');
    expect(DISCOVERY_QUESTIONS[4].inputType).toBe('structured_offerings');
    expect(DISCOVERY_QUESTIONS[6].inputType).toBe('contact_group');
    expect(DISCOVERY_QUESTIONS[7].inputType).toBe('file_upload_links');
    expect(DISCOVERY_QUESTIONS[8].inputType).toBe('style_preferences');
  });

  it('2. validates required questions and blocks advancing with empty input', () => {
    let state = createInitialQuestionnaireState('sess_1');
    state = questionnaireReducer(state, { type: 'NEXT' });
    expect(state.currentIndex).toBe(0);
    expect(state.validationError).toContain('Please share a brief response');

    const err = validateQuestionAnswer(DISCOVERY_QUESTIONS[0], {
      text: 'Too short',
      updatedAt: new Date().toISOString(),
    });
    expect(err).toContain('at least 10 characters');
  });

  it('3. normalizes complete questionnaire data into a valid @aakaar/shared BusinessSpecification without inventing values', () => {
    let state = createInitialQuestionnaireState('sess_contract');
    const now = new Date().toISOString();

    state = questionnaireReducer(state, {
      type: 'SET_ANSWER',
      questionId: 'q_business_overview',
      answer: { text: 'Artisan sourdough bakery in Mysuru', updatedAt: now },
    });
    state = questionnaireReducer(state, {
      type: 'SET_ANSWER',
      questionId: 'q_unique_value',
      answer: { text: '36-hour natural fermentation', updatedAt: now },
    });
    state = questionnaireReducer(state, {
      type: 'SET_ANSWER',
      questionId: 'q_target_audience',
      answer: { selectedOptions: ['local_families'], text: 'Daily bread lovers', updatedAt: now },
    });
    state = questionnaireReducer(state, {
      type: 'SET_ANSWER',
      questionId: 'q_website_goals',
      answer: { selectedOptions: ['contact_message', 'visit_store'], updatedAt: now },
    });
    state = questionnaireReducer(state, {
      type: 'SET_ANSWER',
      questionId: 'q_products_services',
      answer: {
        offerings: [
          {
            id: 'o1',
            name: 'Country Sourdough',
            price: 'INR 320',
            description: 'Naturally leavened loaf',
          },
        ],
        text: 'Baked fresh every morning',
        updatedAt: now,
      },
    });
    state = questionnaireReducer(state, {
      type: 'SET_ANSWER',
      questionId: 'q_business_materials',
      answer: {
        files: [
          {
            id: 'mat_1',
            name: 'menu.pdf',
            sizeBytes: 1024,
            mimeType: 'application/pdf',
            category: 'pdf',
          },
        ],
        links: ['https://instagram.com/morrowcrumb'],
        updatedAt: now,
      },
    });
    state = questionnaireReducer(state, {
      type: 'SET_ANSWER',
      questionId: 'q_visual_style',
      answer: { selectedOptions: ['warm_welcoming'], updatedAt: now },
    });
    state = questionnaireReducer(state, {
      type: 'SET_CONFIRMATIONS',
      confirmations: {
        businessName: 'Morrow & Crumb',
        industry: 'Bakery',
      },
    });

    const normalized = normalizeToBusinessSpecification(state);
    expect(normalized.ready).toBe(true);
    expect(normalized.missingFields).toEqual([]);
    expect(normalized.businessSpec).not.toBeNull();

    // Validate directly against @aakaar/shared BusinessSpecificationSchema
    const zodResult = BusinessSpecificationSchema.safeParse(normalized.businessSpec);
    expect(zodResult.success).toBe(true);

    // Original answers, provenance, files, and links preserved
    expect(normalized.draft.businessIdentity.overviewRaw).toBe(
      'Artisan sourdough bakery in Mysuru'
    );
    expect(normalized.draft.businessIdentity.provenance).toBe('owner_confirmed');
    expect(normalized.draft.uploadedAssetReferences).toHaveLength(1);
    expect(normalized.draft.externalLinks).toEqual(['https://instagram.com/morrowcrumb']);
  });

  it('4. handles missing mandatory fields explicitly without fabricating businessName, industry, or brandTone', () => {
    let state = createInitialQuestionnaireState('sess_missing');
    const now = new Date().toISOString();

    state = questionnaireReducer(state, {
      type: 'SET_ANSWER',
      questionId: 'q_business_overview',
      answer: { text: 'Family dental clinic in Pune', updatedAt: now },
    });
    state = questionnaireReducer(state, { type: 'NEXT' }); // Q2
    state = questionnaireReducer(state, {
      type: 'SET_ANSWER',
      questionId: 'q_unique_value',
      answer: { text: 'Gentle pediatric care', updatedAt: now },
    });
    state = questionnaireReducer(state, { type: 'NEXT' }); // Q3
    state = questionnaireReducer(state, {
      type: 'SET_ANSWER',
      questionId: 'q_target_audience',
      answer: { selectedOptions: ['local_families'], updatedAt: now },
    });
    state = questionnaireReducer(state, { type: 'NEXT' }); // Q4
    state = questionnaireReducer(state, {
      type: 'SET_ANSWER',
      questionId: 'q_website_goals',
      answer: { selectedOptions: ['book_appointment'], updatedAt: now },
    });
    state = questionnaireReducer(state, { type: 'NEXT' }); // Q5
    state = questionnaireReducer(state, {
      type: 'SET_ANSWER',
      questionId: 'q_products_services',
      answer: { offerings: [{ id: 'p1', name: 'Dental Checkup' }], updatedAt: now },
    });
    state = questionnaireReducer(state, { type: 'NEXT' }); // Q6
    for (let i = 0; i < 5; i++) {
      state = questionnaireReducer(state, { type: 'SKIP' });
    }

    const res = normalizeToBusinessSpecification(state);
    expect(res.ready).toBe(false);
    expect(res.businessSpec).toBeNull();
    expect(res.missingFields).toEqual(['businessName', 'industry', 'brandTone']);
    expect(res.draft.unknownAndSkippedQuestions).toContain('q_visual_style');
    expect(res.draft.contactInformation.provenance).toBe('skipped');
  });

  it('5. marks InMemoryQuestionnairePersistenceAdapter as non-durable and supports save/load', async () => {
    const adapter = new InMemoryQuestionnairePersistenceAdapter();
    expect(adapter.isDurable).toBe(false);

    let state = createInitialQuestionnaireState('sess_resume');
    state = questionnaireReducer(state, {
      type: 'SET_ANSWER',
      questionId: 'q_business_overview',
      answer: { text: 'Independent dental clinic in Pune', updatedAt: new Date().toISOString() },
    });
    await adapter.saveDraft(state);

    const loaded = await adapter.loadDraft('sess_resume');
    expect(loaded?.answers.q_business_overview?.text).toBe(
      'Independent dental clinic in Pune'
    );
    expect(computeQuestionnaireProgress(state).answeredCount).toBe(1);
    expect(mapQuestionnaireToBusinessSpecDraft(state).businessIdentity.provenance).toBe(
      'owner_confirmed'
    );
  });

  it('6. preserves interim voice transcript when manually stopped before isFinal fires', async () => {
    const svc = new BrowserSpeechTranscriptionService();
    let activeRecognition: {
      onresult: ((e: unknown) => void) | null;
      onend: (() => void) | null;
      start: () => void;
      stop: () => void;
      abort: () => void;
    } | null = null;

    class MockSpeechRecognition {
      continuous = false;
      interimResults = false;
      lang = '';
      onresult: ((e: unknown) => void) | null = null;
      onerror: ((e: unknown) => void) | null = null;
      onend: (() => void) | null = null;
      start() {
        activeRecognition = this;
      }
      stop() {
        this.onend?.();
      }
      abort() {}
    }

    (globalThis as unknown as { window: Record<string, unknown> }).window = {
      SpeechRecognition: MockSpeechRecognition,
    };

    try {
      let finalTranscript = '';
      await svc.start('en-IN', {
        onFinalTranscript: (res) => {
          finalTranscript = res.transcript;
        },
      });

      // Emit only an interim (non-final) result, then manually stop
      activeRecognition!.onresult?.({
        resultIndex: 0,
        results: [{ isFinal: false, 0: { transcript: 'Freshly baked bread every morning' } }],
      });
      await svc.stop();

      expect(finalTranscript).toBe('Freshly baked bread every morning');
    } finally {
      delete (globalThis as unknown as { window?: unknown }).window;
    }
  });
});
