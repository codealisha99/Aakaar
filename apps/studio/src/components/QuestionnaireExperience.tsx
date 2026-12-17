'use client';

import { useEffect, useMemo, useReducer, useRef, useState, type KeyboardEvent } from 'react';
import { animateProgressFill, animateQuestionEnter } from '../lib/motion';
import { normalizeToBusinessSpecification } from '../lib/questionnaire/business-spec-mapper';
import {
  computeQuestionnaireProgress,
  createInitialQuestionnaireState,
  findFirstBlockingIndex,
  isQuestionAnswered,
  type QuestionAnswer,
  type QuestionnairePersistenceAdapter,
  type QuestionnaireState,
  questionnaireReducer,
  type SaveStatus,
  validateQuestionAnswer,
} from '../lib/questionnaire/questionnaire-state';
import { createBrowserPersistenceAdapter } from '../lib/questionnaire/indexeddb-persistence';
import { DISCOVERY_QUESTIONS } from '../lib/questionnaire/questions';
import type { TranscriptionService } from '../lib/questionnaire/transcription-service';
import { AakaarBrandMark } from './AakaarBrandMark';
import { DiscoverySummary } from './DiscoverySummary';
import { QuestionInputs } from './QuestionInputs';

interface QuestionnaireExperienceProps {
  persistenceAdapter?: QuestionnairePersistenceAdapter;
  transcriptionService?: TranscriptionService;
  sessionId?: string;
}

const pad = (n: number) => String(n).padStart(2, '0');

function useAutosave(adapter: QuestionnairePersistenceAdapter, state: QuestionnaireState): SaveStatus {
  const [saveStatus, setSaveStatus] = useState<SaveStatus>('idle');
  const latest = useRef(state);
  latest.current = state;
  const inFlight = useRef(false);
  const queued = useRef<QuestionnaireState | null>(null);
  const seq = useRef(0);

  useEffect(() => {
    if (Object.keys(state.answers).length === 0 && state.skippedIds.length === 0) return;
    let cancelled = false;

    const runSave = async (target: QuestionnaireState) => {
      if (inFlight.current) {
        queued.current = target;
        return;
      }
      inFlight.current = true;
      const mySeq = ++seq.current;
      if (!cancelled) setSaveStatus('saving');
      try {
        await adapter.saveDraft(target);
        if (!cancelled && mySeq === seq.current) setSaveStatus('saved');
      } catch {
        if (!cancelled && mySeq === seq.current) setSaveStatus('error');
      } finally {
        inFlight.current = false;
        const next = queued.current;
        queued.current = null;
        if (next && !cancelled) void runSave(next);
      }
    };

    const timer = setTimeout(() => void runSave(latest.current), 350);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [adapter, state.answers, state.skippedIds, state.confirmations, state.currentIndex, state.completed]);

  return saveStatus;
}

export function QuestionnaireExperience({
  persistenceAdapter,
  transcriptionService,
  sessionId = 'aakaar_discovery_draft',
}: QuestionnaireExperienceProps) {
  const adapter = useMemo(
    () => persistenceAdapter ?? createBrowserPersistenceAdapter(),
    [persistenceAdapter]
  );
  const [state, dispatch] = useReducer(questionnaireReducer, sessionId, (id) => createInitialQuestionnaireState(id));
  const [attempted, setAttempted] = useState(false);
  const [shakeKey, setShakeKey] = useState(0);
  // Draft lookup finished (client-only, so server and client markup match until then).
  const [draftChecked, setDraftChecked] = useState(false);
  const [resumed, setResumed] = useState(false);
  const cardRef = useRef<HTMLDivElement | null>(null);
  const progressBarRef = useRef<HTMLDivElement | null>(null);
  const saveStatus = useAutosave(adapter, state);

  const question = DISCOVERY_QUESTIONS[state.currentIndex];
  const answer = question ? state.answers[question.id] : undefined;
  const progress = computeQuestionnaireProgress(state, DISCOVERY_QUESTIONS);
  const blockingIndex = findFirstBlockingIndex(state.answers);
  const liveError = question ? validateQuestionAnswer(question, answer) : null;
  const isLast = state.currentIndex === DISCOVERY_QUESTIONS.length - 1;
  const shownError = state.validationError ?? (attempted ? liveError : null);

  // Resume a stored draft
  useEffect(() => {
    let active = true;
    adapter
      .loadDraft(sessionId)
      .then((loaded) => {
        if (!active || !loaded) return;
        dispatch({ type: 'RESUME', state: loaded });
        setResumed(Object.keys(loaded.answers).length > 0);
      })
      .catch(() => {
        // Storage unavailable (e.g. blocked in private mode): start fresh; autosave will report the problem.
      })
      .finally(() => active && setDraftChecked(true));
    return () => {
      active = false;
    };
  }, [adapter, sessionId]);

  const startOver = () => {
    if (!window.confirm('Clear all your answers and start again?')) return;
    void adapter.clearDraft(sessionId).catch(() => undefined);
    dispatch({ type: 'RESUME', state: createInitialQuestionnaireState(sessionId) });
    setResumed(false);
  };

  // New question: reset error display (unless the reducer sent us here with a message), animate, focus first field
  useEffect(() => {
    setAttempted(Boolean(state.validationError));
    animateQuestionEnter(cardRef.current, state.direction);
    window.scrollTo({ top: 0 });
    if (state.completed || window.matchMedia('(max-width: 720px)').matches) return;
    const first = cardRef.current?.querySelector<HTMLElement>(
      'input:not([type=file]):not([type=hidden]), textarea, .choice'
    );
    first?.focus({ preventScroll: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.currentIndex, state.completed]);

  useEffect(() => {
    animateProgressFill(progressBarRef.current, progress.percentage);
  }, [progress.percentage]);

  // When answers can't be saved in this browser, warn before the owner loses them.
  useEffect(() => {
    if ((adapter.isDurable && saveStatus !== 'error') || state.completed) return;
    const hasAnswers = Object.keys(state.answers).length > 0;
    if (!hasAnswers) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [adapter.isDurable, saveStatus, state.answers, state.completed]);

  const updateAnswer = (partial: Partial<QuestionAnswer>) => {
    if (!question) return;
    dispatch({
      type: 'SET_ANSWER',
      questionId: question.id,
      answer: { ...state.answers[question.id], ...partial, updatedAt: new Date().toISOString() },
    });
  };

  const goNext = () => {
    if (liveError) {
      setAttempted(true);
      setShakeKey((k) => k + 1);
      dispatch({ type: 'NEXT' }); // records the validation message in state
      cardRef.current
        ?.querySelector<HTMLElement>('[aria-invalid="true"], .dropzone, input, textarea')
        ?.focus({ preventScroll: false });
      return;
    }
    dispatch({ type: 'NEXT' });
  };

  const onCardKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.defaultPrevented || e.key !== 'Enter' || e.nativeEvent.isComposing) return;
    const target = e.target as HTMLElement;
    const isTextarea = target.tagName === 'TEXTAREA';
    const isInput = target.tagName === 'INPUT';
    if (e.metaKey || e.ctrlKey || (isInput && !isTextarea)) {
      e.preventDefault();
      goNext();
    }
  };

  const normalization = useMemo(
    () => (state.completed ? normalizeToBusinessSpecification(state) : null),
    [state]
  );

  const saveLabel = !draftChecked
    ? ''
    : !adapter.isDurable
    ? saveStatus === 'error'
      ? 'Save error · kept in this tab'
      : 'Kept in this tab'
    : {
        idle: 'Autosave on',
        saving: 'Saving…',
        saved: 'Saved in this browser',
        error: 'Could not save · keep this tab open',
      }[saveStatus];

  const continueLabel = state.returnToSummary ? 'Save & review' : isLast ? 'Review answers' : 'Continue';

  return (
    <div className="disc-shell aakaar-grid-bg">
      <header className="disc-header">
        <div className="disc-header-inner">
          <AakaarBrandMark compact />
          <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
            <span
              data-testid="autosave-status"
              style={{ fontSize: 12.5, color: saveStatus === 'error' ? 'var(--danger)' : 'var(--ink-muted)' }}
            >
              {saveLabel}
            </span>
            <span className="badge" data-testid="question-progress-label">
              {state.completed ? 'Complete' : `${pad(progress.currentStep)} / ${pad(progress.totalSteps)}`}
            </span>
          </div>
        </div>
        <div
          className="disc-progress"
          role="progressbar"
          aria-valuenow={progress.percentage}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label="Questionnaire progress"
        >
          <div ref={progressBarRef} style={{ width: `${progress.percentage}%` }} />
        </div>
      </header>

      <main className="disc-body">
        <nav className="disc-rail" aria-label="Questions">
          {DISCOVERY_QUESTIONS.map((q, idx) => {
            const done = isQuestionAnswered(q, state.answers[q.id]);
            const current = !state.completed && idx === state.currentIndex;
            const locked = blockingIndex !== -1 && idx > blockingIndex;
            return (
              <button
                key={q.id}
                type="button"
                disabled={locked}
                aria-current={current ? 'step' : undefined}
                title={locked ? 'Answer the earlier required questions first' : q.title}
                onClick={() => dispatch({ type: 'GO_TO', index: idx })}
              >
                <span className={`rail-dot${done ? ' done' : current ? ' current' : ''}`}>
                  {done ? '✓' : idx + 1}
                </span>
                <span style={{ flex: 1 }}>{q.section}</span>
                {q.required && !done && <span style={{ color: 'var(--accent-clay)' }} aria-label="required">*</span>}
              </button>
            );
          })}
          <p style={{ fontSize: 12, color: 'var(--ink-muted)', margin: '16px 10px 0', lineHeight: 1.5 }}>
            {progress.answeredCount} of {DISCOVERY_QUESTIONS.length} answered
          </p>
        </nav>

        <div ref={cardRef} className="disc-card" onKeyDown={onCardKeyDown}>
          {resumed && (
            <div
              role="status"
              className="card"
              style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 12, padding: '12px 16px', marginBottom: 28, fontSize: 14 }}
            >
              <span>
                <strong>Welcome back.</strong> We kept your answers — carry on where you left off.
              </span>
              <span style={{ display: 'flex', gap: 4 }}>
                <button type="button" className="btn btn-text btn-sm" onClick={startOver}>
                  Start over
                </button>
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => setResumed(false)}>
                  Dismiss
                </button>
              </span>
            </div>
          )}
          {state.completed ? (
            <DiscoverySummary
              state={state}
              normalization={normalization}
              onEdit={(index) => dispatch({ type: 'GO_TO', index })}
              onBack={() => dispatch({ type: 'BACK' })}
              onGenerationStarted={() => void adapter.clearDraft(sessionId).catch(() => undefined)}
            />
          ) : question ? (
            <section
              key={question.id}
              data-testid={`question-screen-${question.id}`}
              aria-labelledby="current-question-heading"
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 16 }}>
                <span className="eyebrow" style={{ margin: 0 }}>
                  {pad(question.order)} · {question.section}
                </span>
                <span className={`badge${question.required ? ' badge-required' : ''}`}>
                  {question.required ? 'Required' : 'Optional'}
                </span>
              </div>

              <h1 id="current-question-heading" className="aakaar-display">
                {question.title}
              </h1>
              <p className="disc-desc">{question.description}</p>

              <QuestionInputs
                question={question}
                answer={answer}
                onChange={updateAnswer}
                showErrors={Boolean(shownError)}
                transcriptionService={transcriptionService}
              />

              {shownError && (
                <div
                  key={shakeKey}
                  role="alert"
                  data-testid="question-validation-error"
                  className={`alert${shakeKey ? ' shake' : ''}`}
                  style={{ marginTop: 18 }}
                >
                  <span aria-hidden="true">!</span>
                  {shownError}
                </div>
              )}

              <div className="disc-nav">
                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <button
                    type="button"
                    className="btn btn-ghost"
                    onClick={() => dispatch({ type: 'BACK' })}
                    disabled={state.currentIndex === 0}
                  >
                    ← Back
                  </button>
                  {question.skippable && !question.required && (
                    <button type="button" className="btn btn-text" onClick={() => dispatch({ type: 'SKIP' })}>
                      Skip for now
                    </button>
                  )}
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
                  <span id="continue-hint" className="kbd-hint" style={{ fontSize: 12, color: 'var(--ink-muted)' }}>
                    {liveError && question.required ? (
                      'Answer to continue'
                    ) : (
                      <>
                        <span className="kbd">⌘/Ctrl ↵</span>
                      </>
                    )}
                  </span>
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={goNext}
                    aria-describedby="continue-hint"
                    style={liveError ? { opacity: 0.6 } : undefined}
                  >
                    {continueLabel} <span className="arrow" aria-hidden="true">→</span>
                  </button>
                </div>
              </div>
            </section>
          ) : null}
        </div>
      </main>
    </div>
  );
}
