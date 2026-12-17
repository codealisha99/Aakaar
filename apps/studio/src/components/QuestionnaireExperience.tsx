'use client';

import { GenerateWebsiteButton } from './GenerateWebsiteButton';
import { useEffect, useMemo, useReducer, useRef, useState } from 'react';
import Link from 'next/link';
import { animateProgressFill, animateQuestionEnter } from '../lib/motion';
import {
  mapQuestionnaireToBusinessSpecDraft,
  normalizeToBusinessSpecification,
} from '../lib/questionnaire/business-spec-mapper';
import {
  computeQuestionnaireProgress,
  createInitialQuestionnaireState,
  InMemoryQuestionnairePersistenceAdapter,
  type OfferingItem,
  type QuestionAnswer,
  type QuestionnairePersistenceAdapter,
  type QuestionnaireState,
  questionnaireReducer,
  type SaveStatus,
} from '../lib/questionnaire/questionnaire-state';
import { DISCOVERY_QUESTIONS, type DiscoveryQuestion } from '../lib/questionnaire/questions';
import type { TranscriptionService } from '../lib/questionnaire/transcription-service';
import { AakaarBrandMark } from './AakaarBrandMark';
import { MaterialUploadPanel } from './MaterialUploadPanel';
import { VoiceRecorderPanel } from './VoiceRecorderPanel';

interface QuestionnaireExperienceProps {
  persistenceAdapter?: QuestionnairePersistenceAdapter;
  transcriptionService?: TranscriptionService;
  sessionId?: string;
}

export function QuestionnaireExperience({
  persistenceAdapter,
  transcriptionService,
  sessionId = 'aakaar_discovery_draft',
}: QuestionnaireExperienceProps) {
  const adapter = useMemo(
    () => persistenceAdapter ?? new InMemoryQuestionnairePersistenceAdapter(),
    [persistenceAdapter]
  );

  const [state, dispatch] = useReducer(
    questionnaireReducer,
    sessionId,
    (id) => createInitialQuestionnaireState(id)
  );

  const [styleLinkDraft, setStyleLinkDraft] = useState('');
  const [saveStatus, setSaveStatus] = useState<SaveStatus>('idle');
  const questionCardRef = useRef<HTMLDivElement | null>(null);
  const progressBarRef = useRef<HTMLDivElement | null>(null);
  const saveInFlightRef = useRef(false);
  const queuedStateRef = useRef<QuestionnaireState | null>(null);
  const saveSeqRef = useRef(0);
  const latestStateRef = useRef(state);
  latestStateRef.current = state;

  const currentQuestion: DiscoveryQuestion | undefined =
    DISCOVERY_QUESTIONS[state.currentIndex];
  const progress = computeQuestionnaireProgress(state, DISCOVERY_QUESTIONS);

  // Resume draft if adapter already has one
  useEffect(() => {
    let active = true;
    adapter.loadDraft(sessionId).then((loaded) => {
      if (active && loaded) {
        dispatch({ type: 'RESUME', state: loaded });
      }
    });
    return () => {
      active = false;
    };
  }, [adapter, sessionId]);

  // Autosave-ready persistence hook (triggered only by answer/navigation changes, never saveStatus)
  useEffect(() => {
    const hasContent =
      Object.keys(state.answers).length > 0 ||
      state.skippedIds.length > 0 ||
      Boolean(state.confirmations?.businessName || state.confirmations?.industry || state.confirmations?.brandTone);
    if (!hasContent) {
      return;
    }

    let cancelled = false;
    const runSave = async (targetState: QuestionnaireState) => {
      if (saveInFlightRef.current) {
        queuedStateRef.current = targetState;
        return;
      }
      saveInFlightRef.current = true;
      const seq = ++saveSeqRef.current;
      if (!cancelled) setSaveStatus('saving');

      try {
        await adapter.saveDraft(targetState);
        if (!cancelled && seq === saveSeqRef.current) {
          setSaveStatus('saved');
        }
      } catch {
        if (!cancelled && seq === saveSeqRef.current) {
          setSaveStatus('error');
        }
      } finally {
        saveInFlightRef.current = false;
        const queued = queuedStateRef.current;
        queuedStateRef.current = null;
        if (queued && !cancelled) {
          void runSave(queued);
        }
      }
    };

    const timer = setTimeout(() => {
      void runSave(latestStateRef.current);
    }, 350);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [
    adapter,
    state.answers,
    state.skippedIds,
    state.confirmations,
    state.currentIndex,
    state.completed,
  ]);

  // GSAP question transition
  useEffect(() => {
    animateQuestionEnter(questionCardRef.current, state.direction);
  }, [state.currentIndex, state.completed, state.direction]);

  // GSAP progress bar animation
  useEffect(() => {
    animateProgressFill(progressBarRef.current, progress.percentage);
  }, [progress.percentage]);

  const currentAnswer: QuestionAnswer | undefined = currentQuestion
    ? state.answers[currentQuestion.id]
    : undefined;

  const updateAnswer = (partial: Partial<QuestionAnswer>) => {
    if (!currentQuestion) return;
    dispatch({
      type: 'SET_ANSWER',
      questionId: currentQuestion.id,
      answer: {
        ...currentAnswer,
        ...partial,
        updatedAt: new Date().toISOString(),
      },
    });
  };

  const appendTranscriptToText = (transcript: string) => {
    const existing = currentAnswer?.text?.trim() ?? '';
    const combined = existing ? `${existing}\n${transcript}` : transcript;
    updateAnswer({ text: combined, voiceTranscriptAccepted: true });
  };

  const toggleOption = (optionId: string) => {
    const prev = currentAnswer?.selectedOptions ?? [];
    const next = prev.includes(optionId)
      ? prev.filter((id) => id !== optionId)
      : [...prev, optionId];
    updateAnswer({ selectedOptions: next });
  };

  const addOfferingRow = () => {
    const existing = currentAnswer?.offerings ?? [];
    const newRow: OfferingItem = {
      id: `off_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      name: '',
      price: '',
      description: '',
    };
    updateAnswer({ offerings: [...existing, newRow] });
  };

  const updateOfferingRow = (id: string, patch: Partial<OfferingItem>) => {
    const existing = currentAnswer?.offerings ?? [];
    updateAnswer({
      offerings: existing.map((row) => (row.id === id ? { ...row, ...patch } : row)),
    });
  };

  const removeOfferingRow = (id: string) => {
    const existing = currentAnswer?.offerings ?? [];
    updateAnswer({ offerings: existing.filter((row) => row.id !== id) });
  };

  const addStyleLink = () => {
    const trimmed = styleLinkDraft.trim();
    if (!trimmed) return;
    const prev = currentAnswer?.links ?? [];
    if (!prev.includes(trimmed)) {
      updateAnswer({ links: [...prev, trimmed] });
    }
    setStyleLinkDraft('');
  };

  const normalization = useMemo(
    () => (state.completed ? normalizeToBusinessSpecification(state) : null),
    [state]
  );
  const businessSpecDraft = useMemo(
    () => normalization?.draft ?? (state.completed ? mapQuestionnaireToBusinessSpecDraft(state) : null),
    [normalization, state]
  );

  const autosaveLabel = !adapter.isDurable
    ? saveStatus === 'error'
      ? 'Save error · Kept in this tab'
      : 'In-memory session · Not saved to server'
    : saveStatus === 'saving'
      ? 'Saving draft…'
      : saveStatus === 'saved'
        ? 'Draft saved'
        : saveStatus === 'error'
          ? 'Could not save draft'
          : 'Autosave ready';

  return (
    <div
      className="aakaar-grid-bg"
      style={{
        minHeight: '100vh',
        display: 'flex',
        flexDirection: 'column',
      }}
    >
      {/* Top minimal header */}
      <header
        style={{
          borderBottom: '1px solid var(--border-hairline)',
          backgroundColor: 'rgba(247, 245, 240, 0.9)',
          backdropFilter: 'blur(8px)',
        }}
      >
        <div
          style={{
            maxWidth: 960,
            margin: '0 auto',
            padding: '16px 24px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 16,
          }}
        >
          <AakaarBrandMark compact />

          <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
            <span
              data-testid="autosave-status"
              style={{
                fontSize: 12.5,
                color: saveStatus === 'error' ? 'var(--danger)' : 'var(--ink-muted)',
              }}
            >
              {autosaveLabel}
            </span>
            <span
              className="aakaar-mono"
              data-testid="question-progress-label"
              style={{
                fontSize: 12,
                color: 'var(--ink-secondary)',
                padding: '4px 10px',
                borderRadius: 999,
                border: '1px solid var(--border-hairline)',
                backgroundColor: 'var(--bg-elevated)',
              }}
            >
              {state.completed
                ? 'Complete'
                : `${String(progress.currentStep).padStart(2, '0')} / ${String(progress.totalSteps).padStart(2, '0')}`}
            </span>
          </div>
        </div>

        {/* Understated animated progress bar */}
        <div
          role="progressbar"
          aria-valuenow={progress.percentage}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label="Questionnaire progress"
          style={{
            height: 2,
            width: '100%',
            backgroundColor: 'var(--border-hairline)',
          }}
        >
          <div
            ref={progressBarRef}
            style={{
              height: '100%',
              width: `${progress.percentage}%`,
              backgroundColor: 'var(--accent-olive)',
            }}
          />
        </div>
      </header>

      {/* Main centered single-question canvas */}
      <main
        style={{
          flex: 1,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: '40px 20px 64px',
        }}
      >
        <div
          ref={questionCardRef}
          style={{
            width: '100%',
            maxWidth: 680,
          }}
        >
          {state.completed && businessSpecDraft ? (
            <section
              data-testid="questionnaire-summary"
              style={{
                backgroundColor: 'var(--bg-elevated)',
                border: '1px solid var(--border-hairline)',
                borderRadius: 'var(--radius-lg)',
                padding: '32px 28px',
              }}
            >
              <p
                className="aakaar-mono"
                style={{
                  fontSize: 11,
                  letterSpacing: '0.12em',
                  textTransform: 'uppercase',
                  color: 'var(--accent-olive)',
                  margin: '0 0 10px 0',
                }}
              >
                Discovery Complete
              </p>
              <h1
                className="aakaar-display"
                style={{
                  fontSize: 'clamp(30px, 4vw, 42px)',
                  margin: '0 0 12px 0',
                  color: 'var(--ink-primary)',
                }}
              >
                Thank you. Your business profile is ready.
              </h1>
              <p
                style={{
                  margin: '0 0 24px 0',
                  fontSize: 15,
                  lineHeight: 1.6,
                  color: 'var(--ink-secondary)',
                }}
              >
                Every answer below has been preserved in your own words. Nothing has been rewritten
                or invented. Confirm the details below, then Aakaar&apos;s agents will design, build and
                verify your website.
              </p>

              <div
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 12,
                  marginBottom: 28,
                }}
              >
                {DISCOVERY_QUESTIONS.map((q, idx) => {
                  const ans = state.answers[q.id];
                  const wasSkipped = state.skippedIds.includes(q.id);
                  const summaryLines: string[] = [];
                  if (ans?.selectedOptions?.length && q.options) {
                    const labels = ans.selectedOptions.map(
                      (id) => q.options!.find((o) => o.id === id)?.label ?? id
                    );
                    summaryLines.push(`Selected: ${labels.join(', ')}`);
                  }
                  if (ans?.offerings?.length) {
                    const itemsText = ans.offerings
                      .filter((o) => o.name.trim())
                      .map((o) => `${o.name}${o.price ? ` (${o.price})` : ''}`)
                      .join(', ');
                    if (itemsText) summaryLines.push(`Offerings: ${itemsText}`);
                  }
                  if (ans?.contact) {
                    const c = [
                      ans.contact.location,
                      ans.contact.phone,
                      ans.contact.email,
                      ans.contact.websiteOrSocial,
                    ].filter(Boolean);
                    if (c.length) summaryLines.push(`Contact: ${c.join(' • ')}`);
                  }
                  if (ans?.files?.length) {
                    summaryLines.push(
                      `Files (${ans.files.length}): ${ans.files.map((f) => f.name).join(', ')}`
                    );
                  }
                  if (ans?.links?.length) {
                    summaryLines.push(`Links: ${ans.links.join(', ')}`);
                  }
                  if (ans?.text?.trim()) {
                    summaryLines.push(ans.text.trim());
                  }

                  return (
                    <div
                      key={q.id}
                      style={{
                        padding: '14px 16px',
                        borderRadius: 'var(--radius-sm)',
                        border: '1px solid var(--border-hairline)',
                        backgroundColor: 'var(--bg-ivory)',
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'flex-start',
                        gap: 12,
                      }}
                    >
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontSize: 13.5, fontWeight: 600, color: 'var(--ink-primary)' }}>
                          {q.order}. {q.title}
                        </div>
                        <div
                          style={{
                            fontSize: 13,
                            color: wasSkipped ? 'var(--ink-muted)' : 'var(--ink-secondary)',
                            marginTop: 4,
                            whiteSpace: 'pre-wrap',
                          }}
                        >
                          {wasSkipped
                            ? 'Skipped'
                            : summaryLines.length > 0
                              ? summaryLines.join('\n')
                              : 'Not provided'}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => dispatch({ type: 'GO_TO', index: idx })}
                        className="aakaar-focus-ring"
                        style={{
                          padding: '5px 10px',
                          borderRadius: 'var(--radius-sm)',
                          border: '1px solid var(--border-hairline)',
                          backgroundColor: 'transparent',
                          color: 'var(--ink-secondary)',
                          fontSize: 12.5,
                          cursor: 'pointer',
                          flexShrink: 0,
                        }}
                      >
                        Edit
                      </button>
                    </div>
                  );
                })}
              </div>

              {normalization && (
                <div
                  data-testid="generation-readiness-panel"
                  style={{
                    padding: '18px 18px',
                    borderRadius: 'var(--radius-md)',
                    border: '1px solid var(--border-hairline)',
                    backgroundColor: 'var(--bg-ivory)',
                    marginBottom: 24,
                  }}
                >
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: 12,
                      marginBottom: 10,
                    }}
                  >
                    <strong style={{ fontSize: 14, color: 'var(--ink-primary)' }}>
                      Confirm details for website generation
                    </strong>
                    <span
                      className="aakaar-mono"
                      style={{
                        fontSize: 11,
                        padding: '3px 8px',
                        borderRadius: 999,
                        backgroundColor: normalization.ready
                          ? 'var(--accent-olive-soft)'
                          : 'var(--bg-surface)',
                        color: normalization.ready
                          ? 'var(--accent-olive)'
                          : 'var(--ink-secondary)',
                      }}
                    >
                      {normalization.ready ? 'READY FOR GENERATION' : 'NEEDS CONFIRMATION'}
                    </span>
                  </div>
                  <p style={{ margin: '0 0 12px 0', fontSize: 13, color: 'var(--ink-secondary)' }}>
                    Aakaar never invents your business name or category. Confirm these fields
                    explicitly so your profile matches the generation contract.
                  </p>
                  <div style={{ display: 'grid', gap: 10 }}>
                    <input
                      type="text"
                      aria-label="Confirmed business name"
                      value={state.confirmations?.businessName ?? ''}
                      onChange={(e) =>
                        dispatch({
                          type: 'SET_CONFIRMATIONS',
                          confirmations: { businessName: e.target.value },
                        })
                      }
                      placeholder="Business name (required for generation)"
                      className="aakaar-focus-ring"
                      style={{
                        minHeight: 42,
                        padding: '8px 12px',
                        borderRadius: 'var(--radius-sm)',
                        border: '1px solid var(--border-hairline)',
                        backgroundColor: 'var(--bg-elevated)',
                        fontSize: 14,
                      }}
                    />
                    <input
                      type="text"
                      aria-label="Confirmed industry or category"
                      value={state.confirmations?.industry ?? ''}
                      onChange={(e) =>
                        dispatch({
                          type: 'SET_CONFIRMATIONS',
                          confirmations: { industry: e.target.value },
                        })
                      }
                      placeholder="Industry or business category (e.g. Bakery, Dental Clinic)"
                      className="aakaar-focus-ring"
                      style={{
                        minHeight: 42,
                        padding: '8px 12px',
                        borderRadius: 'var(--radius-sm)',
                        border: '1px solid var(--border-hairline)',
                        backgroundColor: 'var(--bg-elevated)',
                        fontSize: 14,
                      }}
                    />
                    {!normalization.ready &&
                      normalization.missingFields.includes('brandTone') && (
                      <input
                        type="text"
                        aria-label="Confirmed brand tone"
                        value={state.confirmations?.brandTone ?? ''}
                        onChange={(e) =>
                          dispatch({
                            type: 'SET_CONFIRMATIONS',
                            confirmations: { brandTone: e.target.value },
                          })
                        }
                        placeholder="Preferred tone (because look & feeling was skipped)"
                        className="aakaar-focus-ring"
                        style={{
                          minHeight: 42,
                          padding: '8px 12px',
                          borderRadius: 'var(--radius-sm)',
                          border: '1px solid var(--border-hairline)',
                          backgroundColor: 'var(--bg-elevated)',
                          fontSize: 14,
                        }}
                      />
                    )}
                  </div>
                </div>
              )}

              <GenerateWebsiteButton normalization={normalization} />

              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12 }}>
                <button
                  type="button"
                  onClick={() => dispatch({ type: 'BACK' })}
                  className="aakaar-focus-ring"
                  style={{
                    minHeight: 44,
                    padding: '10px 18px',
                    borderRadius: 'var(--radius-sm)',
                    border: '1px solid var(--border-strong)',
                    backgroundColor: 'transparent',
                    color: 'var(--ink-primary)',
                    fontSize: 14,
                    fontWeight: 500,
                    cursor: 'pointer',
                  }}
                >
                  Back to last question
                </button>
                <Link
                  href="/"
                  className="aakaar-focus-ring"
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    minHeight: 44,
                    padding: '10px 20px',
                    borderRadius: 'var(--radius-sm)',
                    backgroundColor: 'var(--accent-olive)',
                    color: '#FAF9F6',
                    fontSize: 14,
                    fontWeight: 600,
                    textDecoration: 'none',
                  }}
                >
                  Return home
                </Link>
              </div>
            </section>
          ) : currentQuestion ? (
            <section
              key={currentQuestion.id}
              data-testid={`question-screen-${currentQuestion.id}`}
              aria-labelledby="current-question-heading"
            >
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 10,
                  marginBottom: 14,
                }}
              >
                <span
                  className="aakaar-mono"
                  style={{
                    fontSize: 12,
                    color: 'var(--accent-olive)',
                    letterSpacing: '0.08em',
                  }}
                >
                  QUESTION {String(currentQuestion.order).padStart(2, '0')}
                </span>
                {!currentQuestion.required && (
                  <span
                    style={{
                      fontSize: 11.5,
                      color: 'var(--ink-muted)',
                      padding: '2px 8px',
                      borderRadius: 999,
                      border: '1px solid var(--border-hairline)',
                    }}
                  >
                    Optional
                  </span>
                )}
              </div>

              <h1
                id="current-question-heading"
                className="aakaar-display"
                style={{
                  fontSize: 'clamp(30px, 4.4vw, 44px)',
                  margin: '0 0 12px 0',
                  color: 'var(--ink-primary)',
                }}
              >
                {currentQuestion.title}
              </h1>

              <p
                style={{
                  margin: '0 0 26px 0',
                  fontSize: 16,
                  lineHeight: 1.6,
                  color: 'var(--ink-secondary)',
                  maxWidth: '58ch',
                }}
              >
                {currentQuestion.description}
              </p>

              {/* Question input area */}
              <div>
                {currentQuestion.inputType === 'textarea_voice' && (
                  <div>
                    <textarea
                      aria-label={currentQuestion.title}
                      value={currentAnswer?.text ?? ''}
                      onChange={(e) => updateAnswer({ text: e.target.value })}
                      rows={5}
                      placeholder={currentQuestion.placeholder}
                      className="aakaar-focus-ring"
                      style={{
                        width: '100%',
                        padding: '16px 18px',
                        borderRadius: 'var(--radius-md)',
                        border: '1px solid var(--border-strong)',
                        backgroundColor: 'var(--bg-elevated)',
                        color: 'var(--ink-primary)',
                        fontFamily: 'var(--font-sans)',
                        fontSize: 16,
                        lineHeight: 1.6,
                        resize: 'vertical',
                      }}
                    />
                    {currentQuestion.examples && currentQuestion.examples.length > 0 && (
                      <div style={{ marginTop: 12 }}>
                        <span style={{ fontSize: 12.5, color: 'var(--ink-muted)' }}>
                          Examples:{' '}
                        </span>
                        <span style={{ fontSize: 12.5, color: 'var(--ink-secondary)' }}>
                          {currentQuestion.examples.join(' • ')}
                        </span>
                      </div>
                    )}
                    {currentQuestion.voiceSupported && (
                      <VoiceRecorderPanel
                        transcriptionService={transcriptionService}
                        onAcceptTranscript={appendTranscriptToText}
                      />
                    )}
                  </div>
                )}

                {(currentQuestion.inputType === 'multi_select' ||
                  currentQuestion.inputType === 'multi_select_text') && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
                    <div
                      style={{
                        display: 'grid',
                        gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
                        gap: 10,
                      }}
                    >
                      {(currentQuestion.options ?? []).map((opt) => {
                        const selected = (currentAnswer?.selectedOptions ?? []).includes(opt.id);
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            aria-pressed={selected}
                            onClick={() => toggleOption(opt.id)}
                            className="aakaar-focus-ring"
                            style={{
                              textAlign: 'left',
                              padding: '14px 16px',
                              minHeight: 52,
                              borderRadius: 'var(--radius-md)',
                              border: selected
                                ? '1.5px solid var(--accent-olive)'
                                : '1px solid var(--border-hairline)',
                              backgroundColor: selected
                                ? 'var(--accent-olive-soft)'
                                : 'var(--bg-elevated)',
                              color: 'var(--ink-primary)',
                              cursor: 'pointer',
                              display: 'flex',
                              flexDirection: 'column',
                              gap: 4,
                            }}
                          >
                            <span style={{ fontSize: 14.5, fontWeight: selected ? 600 : 500 }}>
                              {opt.label}
                            </span>
                            {opt.hint && (
                              <span style={{ fontSize: 12.5, color: 'var(--ink-secondary)' }}>
                                {opt.hint}
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>

                    <textarea
                      aria-label={`${currentQuestion.title} additional details`}
                      value={currentAnswer?.text ?? ''}
                      onChange={(e) => updateAnswer({ text: e.target.value })}
                      rows={2}
                      placeholder={currentQuestion.placeholder}
                      className="aakaar-focus-ring"
                      style={{
                        width: '100%',
                        padding: '12px 14px',
                        borderRadius: 'var(--radius-md)',
                        border: '1px solid var(--border-hairline)',
                        backgroundColor: 'var(--bg-elevated)',
                        color: 'var(--ink-primary)',
                        fontFamily: 'var(--font-sans)',
                        fontSize: 15,
                        lineHeight: 1.5,
                      }}
                    />

                    {currentQuestion.voiceSupported && (
                      <VoiceRecorderPanel
                        transcriptionService={transcriptionService}
                        onAcceptTranscript={appendTranscriptToText}
                      />
                    )}
                  </div>
                )}

                {currentQuestion.inputType === 'structured_offerings' && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                    {(currentAnswer?.offerings ?? []).map((item, idx) => (
                      <div
                        key={item.id}
                        style={{
                          padding: 14,
                          borderRadius: 'var(--radius-md)',
                          border: '1px solid var(--border-hairline)',
                          backgroundColor: 'var(--bg-elevated)',
                          display: 'grid',
                          gap: 10,
                        }}
                      >
                        <div
                          style={{
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                          }}
                        >
                          <span className="aakaar-mono" style={{ fontSize: 11.5, color: 'var(--ink-muted)' }}>
                            ITEM {idx + 1}
                          </span>
                          <button
                            type="button"
                            onClick={() => removeOfferingRow(item.id)}
                            style={{
                              border: 'none',
                              background: 'none',
                              color: 'var(--ink-muted)',
                              fontSize: 12.5,
                              cursor: 'pointer',
                            }}
                          >
                            Remove
                          </button>
                        </div>
                        <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: 10 }}>
                          <input
                            type="text"
                            aria-label={`Product or service ${idx + 1} name`}
                            value={item.name}
                            onChange={(e) => updateOfferingRow(item.id, { name: e.target.value })}
                            placeholder="Product or service name"
                            className="aakaar-focus-ring"
                            style={{
                              minHeight: 42,
                              padding: '8px 12px',
                              borderRadius: 'var(--radius-sm)',
                              border: '1px solid var(--border-hairline)',
                              backgroundColor: 'var(--bg-ivory)',
                              fontSize: 14.5,
                            }}
                          />
                          <input
                            type="text"
                            aria-label={`Product or service ${idx + 1} price`}
                            value={item.price ?? ''}
                            onChange={(e) => updateOfferingRow(item.id, { price: e.target.value })}
                            placeholder="Price (optional)"
                            className="aakaar-focus-ring"
                            style={{
                              minHeight: 42,
                              padding: '8px 12px',
                              borderRadius: 'var(--radius-sm)',
                              border: '1px solid var(--border-hairline)',
                              backgroundColor: 'var(--bg-ivory)',
                              fontSize: 14.5,
                            }}
                          />
                        </div>
                        <input
                          type="text"
                          aria-label={`Product or service ${idx + 1} description`}
                          value={item.description ?? ''}
                          onChange={(e) =>
                            updateOfferingRow(item.id, { description: e.target.value })
                          }
                          placeholder="Short description (optional)"
                          className="aakaar-focus-ring"
                          style={{
                            minHeight: 40,
                            padding: '8px 12px',
                            borderRadius: 'var(--radius-sm)',
                            border: '1px solid var(--border-hairline)',
                            backgroundColor: 'var(--bg-ivory)',
                            fontSize: 14,
                          }}
                        />
                      </div>
                    ))}

                    <div>
                      <button
                        type="button"
                        onClick={addOfferingRow}
                        className="aakaar-focus-ring"
                        style={{
                          minHeight: 42,
                          padding: '9px 16px',
                          borderRadius: 'var(--radius-sm)',
                          border: '1px solid var(--border-strong)',
                          backgroundColor: 'var(--bg-elevated)',
                          color: 'var(--ink-primary)',
                          fontSize: 14,
                          fontWeight: 500,
                          cursor: 'pointer',
                        }}
                      >
                        + Add a product or service
                      </button>
                    </div>

                    <textarea
                      aria-label="Describe your products or services"
                      value={currentAnswer?.text ?? ''}
                      onChange={(e) => updateAnswer({ text: e.target.value })}
                      rows={3}
                      placeholder={currentQuestion.placeholder}
                      className="aakaar-focus-ring"
                      style={{
                        width: '100%',
                        padding: '12px 14px',
                        borderRadius: 'var(--radius-md)',
                        border: '1px solid var(--border-hairline)',
                        backgroundColor: 'var(--bg-elevated)',
                        color: 'var(--ink-primary)',
                        fontFamily: 'var(--font-sans)',
                        fontSize: 15,
                        lineHeight: 1.5,
                      }}
                    />

                    <VoiceRecorderPanel
                      transcriptionService={transcriptionService}
                      onAcceptTranscript={appendTranscriptToText}
                    />
                  </div>
                )}

                {currentQuestion.inputType === 'contact_group' && (
                  <div style={{ display: 'grid', gap: 14 }}>
                    <div style={{ display: 'grid', gap: 12 }}>
                      <input
                        type="text"
                        aria-label="City or address"
                        value={currentAnswer?.contact?.location ?? ''}
                        onChange={(e) =>
                          updateAnswer({
                            contact: { ...currentAnswer?.contact, location: e.target.value },
                          })
                        }
                        placeholder="City, neighbourhood, or street address"
                        className="aakaar-focus-ring"
                        style={{
                          minHeight: 46,
                          padding: '10px 14px',
                          borderRadius: 'var(--radius-sm)',
                          border: '1px solid var(--border-hairline)',
                          backgroundColor: 'var(--bg-elevated)',
                          fontSize: 15,
                        }}
                      />
                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12 }}>
                        <input
                          type="tel"
                          aria-label="Phone or WhatsApp number"
                          value={currentAnswer?.contact?.phone ?? ''}
                          onChange={(e) =>
                            updateAnswer({
                              contact: { ...currentAnswer?.contact, phone: e.target.value },
                            })
                          }
                          placeholder="Phone or WhatsApp number"
                          className="aakaar-focus-ring"
                          style={{
                            minHeight: 46,
                            padding: '10px 14px',
                            borderRadius: 'var(--radius-sm)',
                            border: '1px solid var(--border-hairline)',
                            backgroundColor: 'var(--bg-elevated)',
                            fontSize: 15,
                          }}
                        />
                        <input
                          type="email"
                          aria-label="Email address"
                          value={currentAnswer?.contact?.email ?? ''}
                          onChange={(e) =>
                            updateAnswer({
                              contact: { ...currentAnswer?.contact, email: e.target.value },
                            })
                          }
                          placeholder="Email address"
                          className="aakaar-focus-ring"
                          style={{
                            minHeight: 46,
                            padding: '10px 14px',
                            borderRadius: 'var(--radius-sm)',
                            border: '1px solid var(--border-hairline)',
                            backgroundColor: 'var(--bg-elevated)',
                            fontSize: 15,
                          }}
                        />
                      </div>
                      <input
                        type="text"
                        aria-label="Social media or website link"
                        value={currentAnswer?.contact?.websiteOrSocial ?? ''}
                        onChange={(e) =>
                          updateAnswer({
                            contact: { ...currentAnswer?.contact, websiteOrSocial: e.target.value },
                          })
                        }
                        placeholder="Instagram handle, Google Maps link, or existing website"
                        className="aakaar-focus-ring"
                        style={{
                          minHeight: 46,
                          padding: '10px 14px',
                          borderRadius: 'var(--radius-sm)',
                          border: '1px solid var(--border-hairline)',
                          backgroundColor: 'var(--bg-elevated)',
                          fontSize: 15,
                        }}
                      />
                    </div>
                    <VoiceRecorderPanel
                      transcriptionService={transcriptionService}
                      onAcceptTranscript={appendTranscriptToText}
                    />
                  </div>
                )}

                {currentQuestion.inputType === 'file_upload_links' && (
                  <MaterialUploadPanel
                    files={currentAnswer?.files ?? []}
                    links={currentAnswer?.links ?? []}
                    onChangeFiles={(files) => updateAnswer({ files })}
                    onChangeLinks={(links) => updateAnswer({ links })}
                  />
                )}

                {currentQuestion.inputType === 'style_preferences' && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
                    <div
                      style={{
                        display: 'grid',
                        gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
                        gap: 10,
                      }}
                    >
                      {(currentQuestion.options ?? []).map((opt) => {
                        const selected = (currentAnswer?.selectedOptions ?? []).includes(opt.id);
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            aria-pressed={selected}
                            onClick={() => toggleOption(opt.id)}
                            className="aakaar-focus-ring"
                            style={{
                              textAlign: 'left',
                              padding: '14px 16px',
                              minHeight: 52,
                              borderRadius: 'var(--radius-md)',
                              border: selected
                                ? '1.5px solid var(--accent-olive)'
                                : '1px solid var(--border-hairline)',
                              backgroundColor: selected
                                ? 'var(--accent-olive-soft)'
                                : 'var(--bg-elevated)',
                              color: 'var(--ink-primary)',
                              cursor: 'pointer',
                              display: 'flex',
                              flexDirection: 'column',
                              gap: 4,
                            }}
                          >
                            <span style={{ fontSize: 14.5, fontWeight: selected ? 600 : 500 }}>
                              {opt.label}
                            </span>
                            {opt.hint && (
                              <span style={{ fontSize: 12.5, color: 'var(--ink-secondary)' }}>
                                {opt.hint}
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>

                    <textarea
                      aria-label="Visual preferences description"
                      value={currentAnswer?.text ?? ''}
                      onChange={(e) => updateAnswer({ text: e.target.value })}
                      rows={3}
                      placeholder={currentQuestion.placeholder}
                      className="aakaar-focus-ring"
                      style={{
                        width: '100%',
                        padding: '12px 14px',
                        borderRadius: 'var(--radius-md)',
                        border: '1px solid var(--border-hairline)',
                        backgroundColor: 'var(--bg-elevated)',
                        fontFamily: 'var(--font-sans)',
                        fontSize: 15,
                      }}
                    />

                    <div style={{ display: 'flex', gap: 8 }}>
                      <input
                        type="url"
                        aria-label="Reference website link"
                        value={styleLinkDraft}
                        onChange={(e) => setStyleLinkDraft(e.target.value)}
                        placeholder="Share a website link you like (optional)"
                        className="aakaar-focus-ring"
                        style={{
                          flex: 1,
                          minHeight: 42,
                          padding: '8px 12px',
                          borderRadius: 'var(--radius-sm)',
                          border: '1px solid var(--border-hairline)',
                          backgroundColor: 'var(--bg-elevated)',
                          fontSize: 14,
                        }}
                      />
                      <button
                        type="button"
                        onClick={addStyleLink}
                        className="aakaar-focus-ring"
                        style={{
                          minHeight: 42,
                          padding: '8px 16px',
                          borderRadius: 'var(--radius-sm)',
                          border: '1px solid var(--border-strong)',
                          backgroundColor: 'var(--bg-ivory)',
                          fontSize: 13.5,
                          fontWeight: 500,
                          cursor: 'pointer',
                        }}
                      >
                        Add reference
                      </button>
                    </div>

                    {(currentAnswer?.links?.length ?? 0) > 0 && (
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                        {currentAnswer!.links!.map((lnk) => (
                          <span
                            key={lnk}
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: 8,
                              padding: '5px 10px',
                              borderRadius: 999,
                              backgroundColor: 'var(--bg-surface)',
                              border: '1px solid var(--border-hairline)',
                              fontSize: 12.5,
                            }}
                          >
                            {lnk}
                            <button
                              type="button"
                              aria-label={`Remove ${lnk}`}
                              onClick={() =>
                                updateAnswer({
                                  links: currentAnswer!.links!.filter((x) => x !== lnk),
                                })
                              }
                              style={{
                                border: 'none',
                                background: 'none',
                                cursor: 'pointer',
                                color: 'var(--ink-muted)',
                              }}
                            >
                              ×
                            </button>
                          </span>
                        ))}
                      </div>
                    )}

                    <VoiceRecorderPanel
                      transcriptionService={transcriptionService}
                      onAcceptTranscript={appendTranscriptToText}
                    />
                  </div>
                )}
              </div>

              {state.validationError && (
                <div
                  role="alert"
                  data-testid="question-validation-error"
                  style={{
                    marginTop: 14,
                    padding: '10px 14px',
                    borderRadius: 'var(--radius-sm)',
                    backgroundColor: 'var(--danger-soft)',
                    color: 'var(--danger)',
                    fontSize: 13.5,
                    fontWeight: 500,
                  }}
                >
                  {state.validationError}
                </div>
              )}

              {/* Navigation controls */}
              <div
                style={{
                  display: 'flex',
                  flexWrap: 'wrap',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 12,
                  marginTop: 32,
                  paddingTop: 20,
                  borderTop: '1px solid var(--border-hairline)',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <button
                    type="button"
                    onClick={() => dispatch({ type: 'BACK' })}
                    disabled={state.currentIndex === 0}
                    className="aakaar-focus-ring"
                    style={{
                      minHeight: 44,
                      padding: '10px 18px',
                      borderRadius: 'var(--radius-sm)',
                      border: '1px solid var(--border-hairline)',
                      backgroundColor: 'transparent',
                      color:
                        state.currentIndex === 0 ? 'var(--ink-muted)' : 'var(--ink-primary)',
                      fontSize: 14,
                      fontWeight: 500,
                      cursor: state.currentIndex === 0 ? 'not-allowed' : 'pointer',
                    }}
                  >
                    Back
                  </button>

                  {currentQuestion.skippable && (
                    <button
                      type="button"
                      onClick={() => dispatch({ type: 'SKIP' })}
                      className="aakaar-focus-ring"
                      style={{
                        minHeight: 44,
                        padding: '10px 16px',
                        borderRadius: 'var(--radius-sm)',
                        border: 'none',
                        backgroundColor: 'transparent',
                        color: 'var(--ink-secondary)',
                        fontSize: 14,
                        cursor: 'pointer',
                      }}
                    >
                      Skip for now
                    </button>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => dispatch({ type: 'NEXT' })}
                  className="aakaar-focus-ring"
                  style={{
                    minHeight: 44,
                    padding: '10px 24px',
                    borderRadius: 'var(--radius-sm)',
                    border: 'none',
                    backgroundColor: 'var(--accent-olive)',
                    color: '#FAF9F6',
                    fontSize: 14.5,
                    fontWeight: 600,
                    cursor: 'pointer',
                  }}
                >
                  {state.currentIndex === DISCOVERY_QUESTIONS.length - 1
                    ? 'Finish'
                    : 'Continue'}
                </button>
              </div>
            </section>
          ) : null}
        </div>
      </main>
    </div>
  );
}
