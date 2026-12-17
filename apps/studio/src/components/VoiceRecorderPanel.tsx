'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { transcribeAudio } from '../lib/discovery-api';
import { useLocale } from '../lib/i18n';
import {
  createDefaultTranscriptionService,
  type SpeechLanguageHint,
  type TranscriptionService,
  type VoiceInputState,
} from '../lib/questionnaire/transcription-service';
import { button, cx, fieldCompact, focusRing } from './ui';

const PILL = cx(
  'inline-flex min-h-10 items-center gap-2 rounded-full border px-3.5 py-2 text-[13.5px] transition-colors duration-200',
  focusRing,
);

interface VoiceRecorderPanelProps {
  onAcceptTranscript: (transcript: string) => void;
  transcriptionService?: TranscriptionService;
}

const LANGUAGE_OPTIONS: Array<{ value: SpeechLanguageHint; label: string }> = [
  { value: 'en-IN', label: 'English / Hinglish (India)' },
  { value: 'hi-IN', label: 'Hindi / हिन्दी' },
  { value: 'en-US', label: 'English (International)' },
];

export function VoiceRecorderPanel({
  onAcceptTranscript,
  transcriptionService,
}: VoiceRecorderPanelProps) {
  const service = useMemo(
    () => transcriptionService ?? createDefaultTranscriptionService(transcribeAudio),
    [transcriptionService]
  );

  const [voiceState, setVoiceState] = useState<VoiceInputState>('ready');
  const { locale, t } = useLocale();
  const [language, setLanguage] = useState<SpeechLanguageHint>(locale === 'hi' ? 'hi-IN' : 'en-IN');
  const [draftTranscript, setDraftTranscript] = useState('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [waveTick, setWaveTick] = useState(0);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    if (voiceState === 'recording') {
      timerRef.current = setInterval(() => {
        setWaveTick((t) => (t + 1) % 100);
      }, 180);
    } else if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    return () => {
      if (timerRef.current) {
        clearInterval(timerRef.current);
        timerRef.current = null;
      }
    };
  }, [voiceState]);

  useEffect(() => {
    return () => {
      service.cancel();
    };
  }, [service]);

  const handleStart = async () => {
    setErrorMessage(null);
    setDraftTranscript('');
    await service.start(language, {
      onStateChange: (next) => setVoiceState(next),
      onInterimTranscript: (text) => setDraftTranscript(text),
      onFinalTranscript: (res) => {
        setDraftTranscript(res.transcript);
        setVoiceState('transcription_available');
      },
      onError: (msg, errState) => {
        setErrorMessage(msg);
        setVoiceState(errState);
      },
    });
  };

  const handleStop = async () => {
    await service.stop();
  };

  const handleAccept = () => {
    const trimmed = draftTranscript.trim();
    if (!trimmed) return;
    onAcceptTranscript(trimmed);
    setDraftTranscript('');
    setVoiceState('ready');
    setErrorMessage(null);
  };

  const handleDiscard = () => {
    service.cancel();
    setDraftTranscript('');
    setErrorMessage(null);
    setVoiceState('ready');
  };

  const statusLabel: Record<VoiceInputState, string> = t.voice.status;

  return (
    <div
      data-testid="voice-recorder-panel"
      data-voice-state={voiceState}
      className="mt-3.5 rounded-md border border-line bg-paper px-4 py-3.5"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          {voiceState === 'recording' ? (
            <button
              type="button"
              onClick={handleStop}
              aria-label={t.voice.stop}
              className={cx(PILL, 'border-danger bg-danger-soft font-semibold text-danger')}
            >
              <span aria-hidden="true" className="size-2 rounded-[2px] bg-danger" />
              {t.voice.stop}
            </button>
          ) : (
            <button
              type="button"
              onClick={handleStart}
              disabled={voiceState === 'processing'}
              aria-label={t.voice.speak}
              className={cx(PILL, 'border-line-strong bg-ivory font-medium text-ink hover:bg-surface disabled:cursor-wait')}
            >
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                <rect x="9" y="2" width="6" height="12" rx="3" stroke="currentColor" strokeWidth="1.8" />
                <path d="M5 10v2a7 7 0 0 0 14 0v-2M12 19v3M8 22h8" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
              </svg>
              {voiceState === 'processing' ? t.voice.processing : t.voice.speak}
            </button>
          )}

          <span className="text-[13px] text-ink-2">{statusLabel[voiceState]}</span>
        </div>

        <label className="inline-flex items-center gap-1.5 text-[12.5px]">
          <span className="text-ink-muted">{t.voice.language}</span>
          <select
            aria-label={t.voice.language}
            value={language}
            onChange={(e) => setLanguage(e.target.value as SpeechLanguageHint)}
            disabled={voiceState === 'recording'}
            className={cx('rounded-sm border border-line bg-ivory px-2 py-[5px] text-[12.5px] text-ink', focusRing)}
          >
            {LANGUAGE_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </label>
      </div>

      {voiceState === 'recording' && (
        <div aria-label="Audio recording level" className="mt-3 flex h-6 items-center gap-1">
          {Array.from({ length: 18 }).map((_, idx) => (
            <span
              key={idx}
              className="w-[3px] rounded-[2px] bg-olive opacity-75 transition-[height] duration-150"
              style={{ height: 6 + ((idx * 7 + waveTick * 3) % 14) }}
            />
          ))}
        </div>
      )}

      {errorMessage && (
        <div role="alert" className="mt-2.5 rounded-sm bg-danger-soft px-3 py-2.5 text-[13px] leading-normal text-danger">
          {errorMessage}
        </div>
      )}

      {(voiceState === 'recording' || voiceState === 'processing' || voiceState === 'transcription_available') && (
        <div className="mt-3">
          <label className="mb-1.5 block text-xs text-ink-muted">
            {voiceState === 'transcription_available' ? t.voice.reviewLabel : t.voice.liveLabel}
          </label>
          <textarea
            aria-label={t.voice.liveLabel}
            value={draftTranscript}
            onChange={(e) => setDraftTranscript(e.target.value)}
            rows={3}
            placeholder={t.voice.placeholder}
            className={cx(fieldCompact, 'resize-y')}
          />
          {voiceState === 'transcription_available' && (
            <div className="mt-2.5 flex gap-2.5">
              <button type="button" onClick={handleAccept} className={button('olive', 'sm')}>
                {t.voice.accept}
              </button>
              <button type="button" onClick={handleDiscard} className={button('ghost', 'sm')}>
                {t.voice.discard}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
