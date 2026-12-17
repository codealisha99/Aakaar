import { describe, expect, it } from 'vitest';
import { BusinessSpecificationSchema } from '@aakaar/shared';
import { DISCOVERY_QUESTIONS } from '../../apps/studio/src/lib/questionnaire/questions.js';
import {
  computeQuestionnaireProgress,
  createInitialQuestionnaireState,
  dropMissingFiles,
  toRemoteDraft,
  toStorableDraft,
  InMemoryQuestionnairePersistenceAdapter,
  questionnaireReducer,
  validateQuestionAnswer,
} from '../../apps/studio/src/lib/questionnaire/questionnaire-state.js';
import {
  mapQuestionnaireToBusinessSpecDraft,
  normalizeToBusinessSpecification,
} from '../../apps/studio/src/lib/questionnaire/business-spec-mapper.js';
import { BrowserSpeechTranscriptionService } from '../../apps/studio/src/lib/questionnaire/transcription-service.js';

function fillAllRequired(initial: ReturnType<typeof createInitialQuestionnaireState>, now: string) {
  const answers: Parameters<typeof questionnaireReducer>[1][] = [
    { type: 'SET_ANSWER', questionId: 'q_business_identity', answer: { identity: { businessName: 'Morrow & Crumb', industry: 'Bakery' }, updatedAt: now } },
    { type: 'SET_ANSWER', questionId: 'q_business_overview', answer: { text: 'Neighbourhood sourdough bakery in Mysuru baking daily', updatedAt: now } },
    { type: 'SET_ANSWER', questionId: 'q_unique_value', answer: { text: '36-hour natural fermentation', updatedAt: now } },
    { type: 'SET_ANSWER', questionId: 'q_target_audience', answer: { selectedOptions: ['local_families'], updatedAt: now } },
    { type: 'SET_ANSWER', questionId: 'q_website_goals', answer: { selectedOptions: ['visit_store'], updatedAt: now } },
    { type: 'SET_ANSWER', questionId: 'q_products_services', answer: { offerings: [{ id: 'o', name: 'Country Sourdough', price: 'INR 320' }], updatedAt: now } },
    { type: 'SET_ANSWER', questionId: 'q_contact_details', answer: { contact: { phone: '+91 98450 12345' }, updatedAt: now } },
    { type: 'SET_ANSWER', questionId: 'q_business_materials', answer: { files: [{ id: 'img', name: 'shop.jpg', sizeBytes: 1, mimeType: 'image/jpeg', category: 'image', uploadStatus: 'uploaded', url: 'https://api.test/uploads/i/shop.jpg', r2ObjectKey: 'uploads/i/shop.jpg' }], updatedAt: now } },
    { type: 'SET_ANSWER', questionId: 'q_visual_style', answer: { selectedOptions: ['warm_welcoming'], updatedAt: now } },
  ];
  return answers.reduce(questionnaireReducer, initial);
}

describe('Aakaar Questionnaire State, Validation, Voice & Contract Mapping', () => {
  it('1. defines all 11 discovery questions with stable IDs and appropriate input types', () => {
    expect(DISCOVERY_QUESTIONS).toHaveLength(11);
    const ids = DISCOVERY_QUESTIONS.map((q) => q.id);
    expect(new Set(ids).size).toBe(11);
    const typeOf = (id: string) => DISCOVERY_QUESTIONS.find((q) => q.id === id)?.inputType;
    expect(typeOf('q_business_identity')).toBe('business_identity');
    expect(typeOf('q_business_overview')).toBe('textarea_voice');
    expect(typeOf('q_target_audience')).toBe('multi_select_text');
    expect(typeOf('q_website_goals')).toBe('multi_select');
    expect(typeOf('q_products_services')).toBe('structured_offerings');
    expect(typeOf('q_contact_details')).toBe('contact_group');
    expect(typeOf('q_business_materials')).toBe('file_upload_links');
    expect(typeOf('q_visual_style')).toBe('style_preferences');
    // Required questions are never skippable
    for (const q of DISCOVERY_QUESTIONS) {
      if (q.required) expect(q.skippable).toBe(false);
    }
  });

  it('2. validates required questions and blocks advancing with empty input', () => {
    let state = createInitialQuestionnaireState('sess_1');
    state = questionnaireReducer(state, { type: 'NEXT' });
    expect(state.currentIndex).toBe(0);
    expect(state.validationError).toContain('business name');

    const overview = DISCOVERY_QUESTIONS.find((q) => q.id === 'q_business_overview')!;
    const err = validateQuestionAnswer(overview, {
      text: 'Too short',
      updatedAt: new Date().toISOString(),
    });
    expect(err).toContain('at least 30 characters');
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
            uploadStatus: 'uploaded',
            url: 'https://api.test/uploads/x/menu.pdf',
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

  it('4. reports missing name/industry/tone explicitly without fabricating them', () => {
    let state = createInitialQuestionnaireState('sess_missing');
    const now = new Date().toISOString();
    state = questionnaireReducer(state, {
      type: 'SET_ANSWER',
      questionId: 'q_business_overview',
      answer: { text: 'Family dental clinic in Pune', updatedAt: now },
    });
    state = questionnaireReducer(state, {
      type: 'SET_ANSWER',
      questionId: 'q_products_services',
      answer: { offerings: [{ id: 'p1', name: 'Dental Checkup' }], updatedAt: now },
    });
    state = questionnaireReducer(state, {
      type: 'SET_ANSWER',
      questionId: 'q_target_audience',
      answer: { selectedOptions: ['local_families'], updatedAt: now },
    });

    const res = normalizeToBusinessSpecification(state);
    expect(res.ready).toBe(false);
    expect(res.businessSpec).toBeNull();
    expect(res.missingFields).toEqual(['businessName', 'industry', 'brandTone']);
  });

  it('4b. never lets the owner skip, jump past, or finish with an unanswered required question', () => {
    const now = new Date().toISOString();
    let state = createInitialQuestionnaireState('sess_gate');

    // SKIP is a no-op on a required question
    state = questionnaireReducer(state, { type: 'SKIP' });
    expect(state.currentIndex).toBe(0);

    // GO_TO cannot jump ahead of the first unanswered required question
    state = questionnaireReducer(state, { type: 'GO_TO', index: 8 });
    expect(state.currentIndex).toBe(0);

    state = fillAllRequired(state, now);
    // Remove the photo after everything else is filled: finishing must jump back to materials
    state = questionnaireReducer(state, {
      type: 'SET_ANSWER',
      questionId: 'q_business_materials',
      answer: {
        files: [{ id: 'f', name: 'menu.pdf', sizeBytes: 1, mimeType: 'application/pdf', category: 'pdf' }],
        updatedAt: now,
      },
    });
    state = questionnaireReducer(state, { type: 'GO_TO', index: DISCOVERY_QUESTIONS.length - 1 });
    const materialsIndex = DISCOVERY_QUESTIONS.findIndex((q) => q.id === 'q_business_materials');
    expect(state.currentIndex).toBe(materialsIndex);
    state = questionnaireReducer(state, { type: 'NEXT' });
    expect(state.currentIndex).toBe(materialsIndex);
    expect(state.validationError).toContain('photo or your logo');
  });

  it('4c. validates contact formats and requires a way to reach the business', () => {
    const contactQ = DISCOVERY_QUESTIONS.find((q) => q.id === 'q_contact_details')!;
    const at = new Date().toISOString();
    expect(validateQuestionAnswer(contactQ, { contact: { location: 'Pune' }, updatedAt: at })).toContain(
      'phone/WhatsApp'
    );
    expect(validateQuestionAnswer(contactQ, { contact: { phone: '12' }, updatedAt: at })).toContain('phone number');
    expect(validateQuestionAnswer(contactQ, { contact: { email: 'a@b' }, updatedAt: at })).toContain('email');
    expect(validateQuestionAnswer(contactQ, { contact: { phone: '+91 98450 12345' }, updatedAt: at })).toBeNull();
  });

  it('4d. completes only when everything required is valid, and edits from review return to review', () => {
    const now = new Date().toISOString();
    let state = fillAllRequired(createInitialQuestionnaireState('sess_done'), now);
    state = questionnaireReducer(state, { type: 'GO_TO', index: DISCOVERY_QUESTIONS.length - 1 });
    state = questionnaireReducer(state, { type: 'SKIP' });
    expect(state.completed).toBe(true);

    const res = normalizeToBusinessSpecification(state);
    expect(res.ready).toBe(true);
    expect(res.businessSpec?.businessName).toBe('Morrow & Crumb');
    expect(BusinessSpecificationSchema.safeParse(res.businessSpec).success).toBe(true);

    state = questionnaireReducer(state, { type: 'GO_TO', index: 2 });
    expect(state.completed).toBe(false);
    expect(state.returnToSummary).toBe(true);
    state = questionnaireReducer(state, { type: 'NEXT' });
    expect(state.completed).toBe(true);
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

describe('Discovery draft storage helpers', () => {
  it('drops object-URL previews when storing and clears transient UI state', () => {
    const now = new Date().toISOString();
    let state = createInitialQuestionnaireState('sess_store');
    state = questionnaireReducer(state, {
      type: 'SET_ANSWER',
      questionId: 'q_business_materials',
      answer: {
        files: [{ id: 'f', name: 'shop.jpg', sizeBytes: 1, mimeType: 'image/jpeg', category: 'image', previewUrl: 'blob:x' }],
        updatedAt: now,
      },
    });
    const stored = toStorableDraft({ ...state, validationError: 'oops' }, now);
    expect(stored.answers.q_business_materials?.files?.[0]).not.toHaveProperty('previewUrl');
    expect(stored.validationError).toBeNull();
    expect(stored.lastSavedAt).toBe(now);
  });

  it('removes file entries without bytes on resume so the photo requirement is enforced again', () => {
    const now = new Date().toISOString();
    let state = createInitialQuestionnaireState('sess_resume_files');
    state = questionnaireReducer(state, {
      type: 'SET_ANSWER',
      questionId: 'q_business_materials',
      answer: { files: [{ id: 'f', name: 'shop.jpg', sizeBytes: 1, mimeType: 'image/jpeg', category: 'image' }], updatedAt: now },
    });
    const resumed = dropMissingFiles(state);
    expect(resumed.answers.q_business_materials?.files).toEqual([]);
    const materials = DISCOVERY_QUESTIONS.find((q) => q.id === 'q_business_materials')!;
    expect(validateQuestionAnswer(materials, resumed.answers.q_business_materials)).toContain('photo');
  });

  it('counts only photos that finished uploading, and patches async upload results', () => {
    const now = new Date().toISOString();
    const materials = DISCOVERY_QUESTIONS.find((q) => q.id === 'q_business_materials')!;
    let state = createInitialQuestionnaireState('sess_upload');
    state = questionnaireReducer(state, {
      type: 'SET_ANSWER',
      questionId: 'q_business_materials',
      answer: { files: [{ id: 'p1', name: 'a.jpg', sizeBytes: 1, mimeType: 'image/jpeg', category: 'image', uploadStatus: 'uploading' }], updatedAt: now },
    });
    expect(validateQuestionAnswer(materials, state.answers.q_business_materials)).toContain('still uploading');
    state = questionnaireReducer(state, { type: 'PATCH_FILE', questionId: 'q_business_materials', fileId: 'p1', patch: { uploadStatus: 'error' } });
    expect(validateQuestionAnswer(materials, state.answers.q_business_materials)).toContain('Retry');
    state = questionnaireReducer(state, {
      type: 'PATCH_FILE',
      questionId: 'q_business_materials',
      fileId: 'p1',
      patch: { uploadStatus: 'uploaded', url: 'https://api.test/uploads/p1/a.jpg', role: 'logo' },
    });
    expect(validateQuestionAnswer(materials, state.answers.q_business_materials)).toBeNull();
    // Remote drafts carry only uploaded references, never file bytes
    expect(toRemoteDraft(state).answers.q_business_materials?.files?.[0]?.url).toBe('https://api.test/uploads/p1/a.jpg');
    // Uploaded references survive a reload even without the bytes
    expect(dropMissingFiles(state).answers.q_business_materials?.files).toHaveLength(1);
  });
});
