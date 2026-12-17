'use client';

import { useEffect, useMemo, useReducer, useRef, useState, type KeyboardEvent } from 'react';
import { track } from '../lib/analytics';
import { LanguageToggle, useLocale } from '../lib/i18n';
import { animateProgressFill, animateQuestionEnter } from '../lib/motion';
import { normalizeToBusinessSpecification } from '../lib/questionnaire/business-spec-mapper';
import { createBrowserPersistenceAdapter } from '../lib/questionnaire/indexeddb-persistence';
import {
  computeQuestionnaireProgress,
  createInitialQuestionnaireState,
  dropMissingFiles,
  findFirstBlockingIndex,
  isQuestionAnswered,
  type QuestionAnswer,
  type QuestionnaireAction,
  type QuestionnairePersistenceAdapter,
  type QuestionnaireState,
  questionnaireReducer,
  type SaveStatus,
  validateQuestionAnswer,
} from '../lib/questionnaire/questionnaire-state';
import { DISCOVERY_QUESTIONS } from '../lib/questionnaire/questions';
import { localizeQuestion } from '../lib/questionnaire/questions-hi';
import type { TranscriptionService } from '../lib/questionnaire/transcription-service';
import { draftIdFromUrl, useRemoteDraft } from '../lib/use-remote-draft';
import { AakaarBrandMark } from './AakaarBrandMark';
import { DiscoverySummary } from './DiscoverySummary';
import { QuestionInputs } from './QuestionInputs';
import { ShareDraftDialog } from './ShareDraftDialog';
import type { ConfirmedImport } from './WebsiteImport';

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

/** Merges owner-confirmed website details into the relevant answers without overwriting what they typed. */
function importActions(state: QuestionnaireState, d: ConfirmedImport): QuestionnaireAction[] {
  const now = new Date().toISOString();
  const a = state.answers;
  const actions: QuestionnaireAction[] = [];
  const fill = (current: string | undefined, next: string | undefined) => (current?.trim() ? current : next);

  if (d.businessName && !a.q_business_identity?.identity?.businessName?.trim()) {
    actions.push({
      type: 'SET_ANSWER',
      questionId: 'q_business_identity',
      answer: { ...a.q_business_identity, identity: { ...a.q_business_identity?.identity, businessName: d.businessName }, updatedAt: now },
    });
  }
  if (d.description && !a.q_business_overview?.text?.trim()) {
    actions.push({ type: 'SET_ANSWER', questionId: 'q_business_overview', answer: { ...a.q_business_overview, text: d.description, updatedAt: now } });
  }
  const contact = a.q_contact_details?.contact ?? {};
  const merged = {
    ...contact,
    phone: fill(contact.phone, d.phone),
    email: fill(contact.email, d.email),
    location: fill(contact.location, d.address),
    hoursNote: fill(contact.hoursNote, d.hours),
    websiteOrSocial: fill(contact.websiteOrSocial, d.sourceUrl),
  };
  if (JSON.stringify(merged) !== JSON.stringify(contact) && (d.phone || d.email || d.address || d.hours)) {
    actions.push({ type: 'SET_ANSWER', questionId: 'q_contact_details', answer: { ...a.q_contact_details, contact: merged, updatedAt: now } });
  }
  if (d.socialLinks?.length) {
    const links = Array.from(new Set([...(a.q_business_materials?.links ?? []), ...d.socialLinks]));
    actions.push({ type: 'SET_ANSWER', questionId: 'q_business_materials', answer: { ...a.q_business_materials, links, updatedAt: now } });
  }
  return actions;
}

export function QuestionnaireExperience({
  persistenceAdapter,
  transcriptionService,
  sessionId = 'aakaar_discovery_draft',
}: QuestionnaireExperienceProps) {
  const { locale, t } = useLocale();
  const adapter = useMemo(() => persistenceAdapter ?? createBrowserPersistenceAdapter(), [persistenceAdapter]);
  const [state, dispatch] = useReducer(questionnaireReducer, sessionId, (id) => createInitialQuestionnaireState(id));
  const [attempted, setAttempted] = useState(false);
  const [shakeKey, setShakeKey] = useState(0);
  // Draft lookup finished (client-only, so server and client markup match until then).
  const [draftChecked, setDraftChecked] = useState(false);
  const [resumed, setResumed] = useState(false);
  const [remoteMissing, setRemoteMissing] = useState(false);
  const cardRef = useRef<HTMLDivElement | null>(null);
  const progressBarRef = useRef<HTMLDivElement | null>(null);
  const saveStatus = useAutosave(adapter, state);
  const remote = useRemoteDraft(state, draftChecked);

  const rawQuestion = DISCOVERY_QUESTIONS[state.currentIndex];
  const question = rawQuestion ? localizeQuestion(rawQuestion, locale) : undefined;
  const answer = rawQuestion ? state.answers[rawQuestion.id] : undefined;
  const progress = computeQuestionnaireProgress(state, DISCOVERY_QUESTIONS);
  const blockingIndex = findFirstBlockingIndex(state.answers);
  const liveError = rawQuestion ? validateQuestionAnswer(rawQuestion, answer, locale) : null;
  const isLast = state.currentIndex === DISCOVERY_QUESTIONS.length - 1;
  // The reducer records English messages; show the current language's version of the same problem.
  const shownError = state.validationError ? liveError ?? state.validationError : attempted ? liveError : null;
  const identity = state.answers.q_business_identity?.identity;

  // Resume: a continue-on-another-device link wins over this browser's draft.
  useEffect(() => {
    let active = true;
    const linkId = draftIdFromUrl();
    const load = async () => {
      if (linkId) {
        const fromLink = await remote.load(linkId).catch(() => null);
        if (fromLink) {
          remote.adopt(linkId);
          track('discovery_resumed', { source: 'link' });
          return fromLink;
        }
        setRemoteMissing(true);
      }
      const local = await adapter.loadDraft(sessionId);
      if (local) track('discovery_resumed', { source: 'browser' });
      return local;
    };
    load()
      .then((loaded) => {
        if (!active || !loaded) return;
        dispatch({ type: 'RESUME', state: dropMissingFiles({ ...loaded, sessionId }) });
        setResumed(Object.keys(loaded.answers).length > 0);
      })
      .catch(() => {
        // Storage unavailable (e.g. blocked in private mode): start fresh; autosave will report the problem.
      })
      .finally(() => active && setDraftChecked(true));
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [adapter, sessionId]);

  const startOver = () => {
    if (!window.confirm(t.resume.confirm)) return;
    void adapter.clearDraft(sessionId).catch(() => undefined);
    remote.forget();
    dispatch({ type: 'RESUME', state: createInitialQuestionnaireState(sessionId) });
    setResumed(false);
    track('discovery_start_over');
  };

  // New question: reset error display (unless the reducer sent us here with a message), animate, focus first field
  useEffect(() => {
    setAttempted(Boolean(state.validationError));
    animateQuestionEnter(cardRef.current, state.direction);
    window.scrollTo({ top: 0 });
    if (state.completed) {
      track('discovery_completed', { answered: progress.answeredCount });
      return;
    }
    if (rawQuestion) track('discovery_step_viewed', { step: rawQuestion.id, index: state.currentIndex + 1 });
    if (window.matchMedia('(max-width: 720px)').matches) return;
    const first = cardRef.current?.querySelector<HTMLElement>('input:not([type=file]):not([type=hidden]), textarea, .choice');
    first?.focus({ preventScroll: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.currentIndex, state.completed]);

  useEffect(() => {
    animateProgressFill(progressBarRef.current, progress.percentage);
  }, [progress.percentage]);

  // When answers can't be saved in this browser, warn before the owner loses them.
  useEffect(() => {
    if ((adapter.isDurable && saveStatus !== 'error') || state.completed) return;
    if (Object.keys(state.answers).length === 0) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [adapter.isDurable, saveStatus, state.answers, state.completed]);

  const updateAnswer = (partial: Partial<QuestionAnswer>) => {
    if (!rawQuestion) return;
    dispatch({
      type: 'SET_ANSWER',
      questionId: rawQuestion.id,
      answer: { ...state.answers[rawQuestion.id], ...partial, updatedAt: new Date().toISOString() },
    });
  };

  const applyImport = (details: ConfirmedImport): number => {
    const actions = importActions(state, details);
    actions.forEach(dispatch);
    return actions.length;
  };

  const goNext = () => {
    if (liveError) {
      setAttempted(true);
      setShakeKey((k) => k + 1);
      dispatch({ type: 'NEXT' }); // records the validation message in state
      if (rawQuestion) track('discovery_step_blocked', { step: rawQuestion.id });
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
    if (target.closest('dialog, .card')) return; // nested forms handle their own Enter
    const isInput = target.tagName === 'INPUT';
    if (e.metaKey || e.ctrlKey || isInput) {
      e.preventDefault();
      goNext();
    }
  };

  const normalization = useMemo(() => (state.completed ? normalizeToBusinessSpecification(state) : null), [state]);

  const saveLabel = !draftChecked
    ? ''
    : !adapter.isDurable
      ? saveStatus === 'error'
        ? t.save.tabError
        : t.save.keptInTab
      : { idle: t.save.on, saving: t.save.saving, saved: t.save.saved, error: t.save.error }[saveStatus];

  const continueLabel = state.returnToSummary ? t.nav.saveReview : isLast ? t.nav.reviewAnswers : t.nav.continue;

  return (
    <div className="disc-shell aakaar-grid-bg">
      <header className="disc-header">
        <div className="disc-header-inner">
          <AakaarBrandMark compact />
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <span
              data-testid="autosave-status"
              className="hide-sm"
              style={{ fontSize: 12.5, color: saveStatus === 'error' ? 'var(--danger)' : 'var(--ink-muted)' }}
            >
              {saveLabel}
            </span>
            {draftChecked && <ShareDraftDialog createLink={remote.createLink} />}
            <LanguageToggle />
            <span className="badge" data-testid="question-progress-label">
              {state.completed ? t.nav.complete : `${pad(progress.currentStep)} / ${pad(progress.totalSteps)}`}
            </span>
          </div>
        </div>
        <div
          className="disc-progress"
          role="progressbar"
          aria-valuenow={progress.percentage}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label={t.nav.progress}
        >
          <div ref={progressBarRef} style={{ width: `${progress.percentage}%` }} />
        </div>
      </header>

      <main className="disc-body">
        <nav className="disc-rail" aria-label={t.nav.questions}>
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
                title={locked ? t.nav.locked : localizeQuestion(q, locale).title}
                onClick={() => dispatch({ type: 'GO_TO', index: idx })}
              >
                <span className={`rail-dot${done ? ' done' : current ? ' current' : ''}`}>{done ? '✓' : idx + 1}</span>
                <span style={{ flex: 1 }}>{localizeQuestion(q, locale).section}</span>
                {q.required && !done && (
                  <span style={{ color: 'var(--accent-clay)' }} aria-label={t.nav.required}>
                    *
                  </span>
                )}
              </button>
            );
          })}
          <p style={{ fontSize: 12, color: 'var(--ink-muted)', margin: '16px 10px 0', lineHeight: 1.5 }}>
            {t.nav.answeredOf(progress.answeredCount, DISCOVERY_QUESTIONS.length)}
          </p>
        </nav>

        <div ref={cardRef} className="disc-card" onKeyDown={onCardKeyDown}>
          {(resumed || remoteMissing) && (
            <div
              role="status"
              className="card"
              style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 12, padding: '12px 16px', marginBottom: 28, fontSize: 14 }}
            >
              <span>
                {remoteMissing && !resumed ? (
                  t.resume.remoteMissing
                ) : (
                  <>
                    <strong>{t.resume.welcome}</strong> {t.resume.body}
                  </>
                )}
              </span>
              <span style={{ display: 'flex', gap: 4 }}>
                {resumed && (
                  <button type="button" className="btn btn-text btn-sm" onClick={startOver}>
                    {t.resume.startOver}
                  </button>
                )}
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => {
                    setResumed(false);
                    setRemoteMissing(false);
                  }}
                >
                  {t.resume.dismiss}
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
              onGenerationStarted={() => {
                track('discovery_build_started');
                void adapter.clearDraft(sessionId).catch(() => undefined);
                remote.forget();
              }}
            />
          ) : question && rawQuestion ? (
            <section key={question.id} data-testid={`question-screen-${question.id}`} aria-labelledby="current-question-heading">
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 16 }}>
                <span className="eyebrow" style={{ margin: 0 }}>
                  {pad(question.order)} · {question.section}
                </span>
                <span className={`badge${question.required ? ' badge-required' : ''}`}>
                  {question.required ? t.nav.required : t.nav.optional}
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
                onPatchFile={(fileId, patch) => dispatch({ type: 'PATCH_FILE', questionId: rawQuestion.id, fileId, patch })}
                onImport={applyImport}
                showErrors={Boolean(shownError)}
                business={{ name: identity?.businessName, industry: identity?.industry }}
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
                  <button type="button" className="btn btn-ghost" onClick={() => dispatch({ type: 'BACK' })} disabled={state.currentIndex === 0}>
                    {t.nav.back}
                  </button>
                  {question.skippable && !question.required && (
                    <button type="button" className="btn btn-text" onClick={() => dispatch({ type: 'SKIP' })}>
                      {t.nav.skip}
                    </button>
                  )}
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
                  <span id="continue-hint" className="kbd-hint" style={{ fontSize: 12, color: 'var(--ink-muted)' }}>
                    {liveError && question.required ? t.nav.answerToContinue : <span className="kbd">⌘/Ctrl ↵</span>}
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
