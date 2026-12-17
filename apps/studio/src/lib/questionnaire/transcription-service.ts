export type VoiceInputState =
  | 'ready'
  | 'recording'
  | 'processing'
  | 'transcription_available'
  | 'transcription_failed'
  | 'permission_denied';

export type SpeechLanguageHint = 'en-IN' | 'hi-IN' | 'en-US';

export interface TranscriptionResult {
  transcript: string;
  languageDetected?: string;
  provider: string;
}

export interface TranscriptionCallbacks {
  onInterimTranscript?: (text: string) => void;
  onFinalTranscript?: (result: TranscriptionResult) => void;
  onStateChange?: (state: VoiceInputState) => void;
  onError?: (message: string, state: 'permission_denied' | 'transcription_failed') => void;
}

/**
 * Provider-independent transcription interface.
 * Allows plugging in a server-proxied ElevenLabs Scribe provider later
 * without changing any questionnaire UI components or exposing credentials in browser code.
 */
export interface TranscriptionService {
  readonly providerName: string;
  isSupported(): boolean;
  start(languageHint: SpeechLanguageHint, callbacks: TranscriptionCallbacks): Promise<void>;
  stop(): Promise<void>;
  cancel(): void;
}

interface BrowserSpeechRecognitionEvent {
  resultIndex: number;
  results: ArrayLike<{
    isFinal: boolean;
    0: { transcript: string };
  }>;
}

interface BrowserSpeechRecognition {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((event: BrowserSpeechRecognitionEvent) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}

function getSpeechRecognitionConstructor(): (new () => BrowserSpeechRecognition) | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    SpeechRecognition?: new () => BrowserSpeechRecognition;
    webkitSpeechRecognition?: new () => BrowserSpeechRecognition;
  };
  return win.SpeechRecognition ?? win.webkitSpeechRecognition ?? null;
}

/**
 * Zero-cost browser Web Speech API adapter for Milestone 1.
 * Gracefully handles permission denial, unsupported browsers, and microphone checks.
 */
export class BrowserSpeechTranscriptionService implements TranscriptionService {
  public readonly providerName = 'browser-speech-api';
  private recognition: BrowserSpeechRecognition | null = null;
  private accumulatedFinal = '';
  private latestInterim = '';
  private activeCallbacks: TranscriptionCallbacks | null = null;
  private stoppedManually = false;

  private cleanupRecognition(): void {
    if (this.recognition) {
      this.recognition.onresult = null;
      this.recognition.onerror = null;
      this.recognition.onend = null;
      this.recognition = null;
    }
  }

  isSupported(): boolean {
    return (
      typeof navigator !== 'undefined' &&
      Boolean(navigator.mediaDevices?.getUserMedia || getSpeechRecognitionConstructor())
    );
  }

  async start(
    languageHint: SpeechLanguageHint,
    callbacks: TranscriptionCallbacks
  ): Promise<void> {
    this.activeCallbacks = callbacks;
    this.accumulatedFinal = '';
    this.latestInterim = '';
    this.stoppedManually = false;

    if (typeof navigator !== 'undefined' && navigator.mediaDevices?.getUserMedia) {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        for (const track of stream.getTracks()) {
          track.stop();
        }
      } catch (err) {
        const name = (err as { name?: string })?.name ?? '';
        if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
          callbacks.onStateChange?.('permission_denied');
          callbacks.onError?.(
            'Microphone access was denied. You can allow microphone access in your browser settings or type your answer instead.',
            'permission_denied'
          );
          return;
        }
        callbacks.onStateChange?.('transcription_failed');
        callbacks.onError?.(
          'Could not access your microphone. Please check your device and try again.',
          'transcription_failed'
        );
        return;
      }
    }

    const RecognitionCtor = getSpeechRecognitionConstructor();
    if (!RecognitionCtor) {
      callbacks.onStateChange?.('transcription_failed');
      callbacks.onError?.(
        'Live voice transcription is not available in this browser yet. Please type your answer or connect a transcription provider.',
        'transcription_failed'
      );
      return;
    }

    const recognition = new RecognitionCtor();
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.lang = languageHint;

    recognition.onresult = (event) => {
      let interim = '';
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const res = event.results[i];
        const chunk = res?.[0]?.transcript ?? '';
        if (res?.isFinal) {
          this.accumulatedFinal = `${this.accumulatedFinal} ${chunk}`.trim();
        } else {
          interim = `${interim} ${chunk}`.trim();
        }
      }
      this.latestInterim = interim;
      const combined = `${this.accumulatedFinal} ${this.latestInterim}`.trim();
      callbacks.onInterimTranscript?.(combined);
    };

    recognition.onerror = (event) => {
      if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
        callbacks.onStateChange?.('permission_denied');
        callbacks.onError?.(
          'Microphone permission was denied. Please enable it in your browser settings.',
          'permission_denied'
        );
      } else if (event.error !== 'aborted') {
        callbacks.onStateChange?.('transcription_failed');
        callbacks.onError?.(
          'Voice capture encountered an issue. You can try again or type your response.',
          'transcription_failed'
        );
      }
    };

    recognition.onend = () => {
      if (this.stoppedManually) {
        const finalText = `${this.accumulatedFinal} ${this.latestInterim}`.trim();
        if (finalText) {
          callbacks.onFinalTranscript?.({
            transcript: finalText,
            languageDetected: languageHint,
            provider: this.providerName,
          });
          callbacks.onStateChange?.('transcription_available');
        } else {
          callbacks.onStateChange?.('transcription_failed');
          callbacks.onError?.(
            'No speech was detected. Please try speaking closer to the microphone.',
            'transcription_failed'
          );
        }
      }
      this.cleanupRecognition();
    };

    this.recognition = recognition;
    callbacks.onStateChange?.('recording');
    recognition.start();
  }

  async stop(): Promise<void> {
    this.stoppedManually = true;
    this.activeCallbacks?.onStateChange?.('processing');
    if (this.recognition) {
      this.recognition.stop();
    }
  }

  cancel(): void {
    this.stoppedManually = false;
    this.accumulatedFinal = '';
    this.latestInterim = '';
    if (this.recognition) {
      try {
        this.recognition.abort();
      } catch {
        // ignore abort errors if not started
      }
      this.cleanupRecognition();
    }
    this.activeCallbacks?.onStateChange?.('ready');
  }
}
