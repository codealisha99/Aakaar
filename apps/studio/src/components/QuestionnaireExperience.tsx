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
import { alert, badge, button, buttonArrow, card, cx, display, focusRing, kbd } from './ui';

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
    const first = cardRef.current?.querySelector<HTMLElement>('input:not([type=file]):not([type=hidden]), textarea, [data-choice]');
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
        ?.querySelector<HTMLElement>('[aria-invalid="true"], [data-dropzone], input, textarea')
        ?.focus({ preventScroll: false });
      return;
    }
    dispatch({ type: 'NEXT' });
  };

  const onCardKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.defaultPrevented || e.key !== 'Enter' || e.nativeEvent.isComposing) return;
    const target = e.target as HTMLElement;
    if (target.closest('dialog, [data-own-enter]')) return; // nested forms handle their own Enter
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
    <div className="flex min-h-screen flex-col">
      <header className="sticky top-0 z-30 border-b border-line bg-ivory/90 backdrop-blur-md">
        <div className="mx-auto flex max-w-[1160px] items-center justify-between gap-4 px-6 py-3.5">
          <AakaarBrandMark compact />
          <div className="flex items-center gap-3">
            <span
              data-testid="autosave-status"
              className={cx('text-[12.5px] max-[720px]:hidden', saveStatus === 'error' ? 'text-danger' : 'text-ink-muted')}
            >
              {saveLabel}
            </span>
            {draftChecked && <ShareDraftDialog createLink={remote.createLink} />}
            <LanguageToggle />
            <span className={badge()} data-testid="question-progress-label">
              {state.completed ? t.nav.complete : `${pad(progress.currentStep)} / ${pad(progress.totalSteps)}`}
            </span>
          </div>
        </div>
        <div
          className="h-1 bg-line"
          role="progressbar"
          aria-valuenow={progress.percentage}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label={t.nav.progress}
        >
          <div ref={progressBarRef} className="h-full bg-marigold" style={{ width: `${progress.percentage}%` }} />
        </div>
      </header>

      <main className="mx-auto grid w-full max-w-[1160px] flex-1 grid-cols-[220px_minmax(0,1fr)] items-start gap-[clamp(28px,5vw,72px)] px-6 pt-[clamp(28px,5vw,64px)] pb-24 max-[960px]:grid-cols-1">
        <nav className="sticky top-24 flex flex-col gap-0.5 max-[960px]:hidden" aria-label={t.nav.questions}>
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
                className={cx(
                  'flex items-center gap-3 rounded-[8px] px-2.5 py-2 text-left text-[13.5px] text-ink-muted transition-colors duration-200',
                  'hover:not-disabled:bg-surface hover:not-disabled:text-ink disabled:cursor-not-allowed disabled:opacity-55',
                  'aria-[current=step]:bg-paper aria-[current=step]:font-semibold aria-[current=step]:text-ink aria-[current=step]:shadow-[inset_0_0_0_1px_var(--color-line)]',
                  focusRing,
                )}
              >
                <span
                  className={cx(
                    'grid size-5 shrink-0 place-items-center rounded-full border-[1.5px] font-mono text-[10px]',
                    done ? 'border-olive bg-olive text-white' : current ? 'border-olive text-olive' : 'border-line-strong',
                  )}
                >
                  {done ? '✓' : idx + 1}
                </span>
                <span className="flex-1">{localizeQuestion(q, locale).section}</span>
                {q.required && !done && (
                  <span className="text-clay" aria-label={t.nav.required}>
                    *
                  </span>
                )}
              </button>
            );
          })}
          <p className="mx-2.5 mt-4 text-xs leading-normal text-ink-muted">
            {t.nav.answeredOf(progress.answeredCount, DISCOVERY_QUESTIONS.length)}
          </p>
        </nav>

        <div ref={cardRef} className="w-full max-w-[720px]" onKeyDown={onCardKeyDown}>
          {(resumed || remoteMissing) && (
            <div role="status" className={cx(card, 'mb-7 flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-sm')}>
              <span>
                {remoteMissing && !resumed ? (
                  t.resume.remoteMissing
                ) : (
                  <>
                    <strong>{t.resume.welcome}</strong> {t.resume.body}
                  </>
                )}
              </span>
              <span className="flex gap-1">
                {resumed && (
                  <button type="button" className={button('text', 'sm')} onClick={startOver}>
                    {t.resume.startOver}
                  </button>
                )}
                <button
                  type="button"
                  className={button('ghost', 'sm')}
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
              <div className="mb-4 flex items-center gap-2.5">
                <span className="text-sm font-semibold text-ink-2">
                  {pad(question.order)} · {question.section}
                </span>
                <span className={badge(question.required ? 'required' : 'neutral')}>
                  {question.required ? t.nav.required : t.nav.optional}
                </span>
              </div>

              <h1 id="current-question-heading" className={cx(display, 'mb-3.5 text-[clamp(34px,4.8vw,54px)]')}>
                {question.title}
              </h1>
              <p className="mb-[30px] max-w-[60ch] text-[16.5px] leading-[1.65] text-ink-2">{question.description}</p>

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
                  className={cx(alert, 'mt-[18px]', shakeKey > 0 && 'animate-shake')}
                >
                  <span aria-hidden="true">!</span>
                  {shownError}
                </div>
              )}

              <div className="mt-9 flex flex-wrap items-center justify-between gap-3 border-t border-line pt-[22px]">
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    data-testid="nav-back"
                    className={button('ghost')}
                    onClick={() => dispatch({ type: 'BACK' })}
                    disabled={state.currentIndex === 0}
                  >
                    {t.nav.back}
                  </button>
                  {question.skippable && !question.required && (
                    <button type="button" className={button('text')} onClick={() => dispatch({ type: 'SKIP' })}>
                      {t.nav.skip}
                    </button>
                  )}
                </div>
                <div className="flex items-center gap-3.5">
                  <span id="continue-hint" className="text-xs text-ink-muted max-[720px]:hidden">
                    {liveError && question.required ? t.nav.answerToContinue : <span className={kbd}>⌘/Ctrl ↵</span>}
                  </span>
                  <button
                    type="button"
                    data-testid="question-next"
                    className={cx(button('primary'), liveError && 'opacity-60')}
                    onClick={goNext}
                    aria-describedby="continue-hint"
                  >
                    {continueLabel} <span className={buttonArrow} aria-hidden="true">→</span>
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
