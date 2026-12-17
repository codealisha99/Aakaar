'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import {
  BrowserSpeechTranscriptionService,
  type SpeechLanguageHint,
  type TranscriptionService,
  type VoiceInputState,
} from '../lib/questionnaire/transcription-service';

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
    () => transcriptionService ?? new BrowserSpeechTranscriptionService(),
    [transcriptionService]
  );

  const [voiceState, setVoiceState] = useState<VoiceInputState>('ready');
  const [language, setLanguage] = useState<SpeechLanguageHint>('en-IN');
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

  const statusLabel: Record<VoiceInputState, string> = {
    ready: 'Speak naturally instead of typing',
    recording: 'Listening — speak in English, Hindi, or mixed speech',
    processing: 'Preparing your transcript…',
    transcription_available: 'Review or edit your transcript before adding it',
    transcription_failed: 'Voice capture could not complete',
    permission_denied: 'Microphone permission is blocked',
  };

  return (
    <div
      data-testid="voice-recorder-panel"
      data-voice-state={voiceState}
      style={{
        marginTop: 14,
        padding: '14px 16px',
        borderRadius: 'var(--radius-md)',
        border: '1px solid var(--border-hairline)',
        backgroundColor: 'var(--bg-elevated)',
      }}
    >
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 12,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          {voiceState === 'recording' ? (
            <button
              type="button"
              onClick={handleStop}
              className="aakaar-focus-ring"
              aria-label="Stop recording"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 8,
                minHeight: 40,
                padding: '8px 14px',
                borderRadius: 999,
                border: '1px solid var(--danger)',
                backgroundColor: 'var(--danger-soft)',
                color: 'var(--danger)',
                fontSize: 13.5,
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              <span
                aria-hidden="true"
                style={{
                  width: 8,
                  height: 8,
                  borderRadius: 2,
                  backgroundColor: 'var(--danger)',
                }}
              />
              Stop recording
            </button>
          ) : (
            <button
              type="button"
              onClick={handleStart}
              disabled={voiceState === 'processing'}
              className="aakaar-focus-ring"
              aria-label="Speak your answer"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 8,
                minHeight: 40,
                padding: '8px 14px',
                borderRadius: 999,
                border: '1px solid var(--border-strong)',
                backgroundColor: 'var(--bg-ivory)',
                color: 'var(--ink-primary)',
                fontSize: 13.5,
                fontWeight: 500,
                cursor: voiceState === 'processing' ? 'wait' : 'pointer',
              }}
            >
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                <rect
                  x="9"
                  y="2"
                  width="6"
                  height="12"
                  rx="3"
                  stroke="currentColor"
                  strokeWidth="1.8"
                />
                <path
                  d="M5 10v2a7 7 0 0 0 14 0v-2M12 19v3M8 22h8"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                />
              </svg>
              {voiceState === 'processing' ? 'Processing…' : 'Speak your answer'}
            </button>
          )}

          <span style={{ fontSize: 13, color: 'var(--ink-secondary)' }}>
            {statusLabel[voiceState]}
          </span>
        </div>

        <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12.5 }}>
          <span style={{ color: 'var(--ink-muted)' }}>Language:</span>
          <select
            aria-label="Speech language"
            value={language}
            onChange={(e) => setLanguage(e.target.value as SpeechLanguageHint)}
            disabled={voiceState === 'recording'}
            className="aakaar-focus-ring"
            style={{
              padding: '5px 8px',
              borderRadius: 'var(--radius-sm)',
              border: '1px solid var(--border-hairline)',
              backgroundColor: 'var(--bg-ivory)',
              color: 'var(--ink-primary)',
              fontSize: 12.5,
            }}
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
        <div
          aria-label="Audio recording level"
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 4,
            height: 24,
            marginTop: 12,
          }}
        >
          {Array.from({ length: 18 }).map((_, idx) => {
            const height = 6 + (((idx * 7 + waveTick * 3) % 14));
            return (
              <span
                key={idx}
                style={{
                  width: 3,
                  height,
                  borderRadius: 2,
                  backgroundColor: 'var(--accent-olive)',
                  opacity: 0.75,
                  transition: 'height 150ms ease',
                }}
              />
            );
          })}
        </div>
      )}

      {errorMessage && (
        <div
          role="alert"
          style={{
            marginTop: 10,
            padding: '10px 12px',
            borderRadius: 'var(--radius-sm)',
            backgroundColor: 'var(--danger-soft)',
            color: 'var(--danger)',
            fontSize: 13,
            lineHeight: 1.5,
          }}
        >
          {errorMessage}
        </div>
      )}

      {(voiceState === 'recording' ||
        voiceState === 'processing' ||
        voiceState === 'transcription_available') && (
        <div style={{ marginTop: 12 }}>
          <label
            style={{
              display: 'block',
              fontSize: 12,
              color: 'var(--ink-muted)',
              marginBottom: 6,
            }}
          >
            {voiceState === 'transcription_available'
              ? 'Transcript (you can edit this before accepting):'
              : 'Live transcript:'}
          </label>
          <textarea
            aria-label="Voice transcript"
            value={draftTranscript}
            onChange={(e) => setDraftTranscript(e.target.value)}
            rows={3}
            placeholder="Your spoken words will appear here…"
            className="aakaar-focus-ring"
            style={{
              width: '100%',
              padding: '10px 12px',
              borderRadius: 'var(--radius-sm)',
              border: '1px solid var(--border-strong)',
              backgroundColor: 'var(--bg-ivory)',
              color: 'var(--ink-primary)',
              fontFamily: 'var(--font-sans)',
              fontSize: 14,
              lineHeight: 1.5,
              resize: 'vertical',
            }}
          />
          {voiceState === 'transcription_available' && (
            <div style={{ display: 'flex', gap: 10, marginTop: 10 }}>
              <button
                type="button"
                onClick={handleAccept}
                className="aakaar-focus-ring"
                style={{
                  minHeight: 38,
                  padding: '7px 14px',
                  borderRadius: 'var(--radius-sm)',
                  border: 'none',
                  backgroundColor: 'var(--accent-olive)',
                  color: '#FAF9F6',
                  fontSize: 13,
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                Use this transcript
              </button>
              <button
                type="button"
                onClick={handleDiscard}
                className="aakaar-focus-ring"
                style={{
                  minHeight: 38,
                  padding: '7px 14px',
                  borderRadius: 'var(--radius-sm)',
                  border: '1px solid var(--border-hairline)',
                  backgroundColor: 'transparent',
                  color: 'var(--ink-secondary)',
                  fontSize: 13,
                  cursor: 'pointer',
                }}
              >
                Discard
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
