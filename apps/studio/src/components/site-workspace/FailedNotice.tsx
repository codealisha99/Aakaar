import { eyebrow, errorText, noticeText, primaryButton, surface } from './styles';

interface Props {
  onTryAgain: () => void;
  hasPreview: boolean;
}

export function FailedNotice({ onTryAgain, hasPreview }: Props) {
  return (
    <section
      aria-labelledby="sw-failed-title"
      style={{
        ...surface,
        padding: 'clamp(20px, 3vw, 32px)',
        marginBottom: hasPreview ? 20 : 0,
      }}
    >
      <p style={eyebrow}>This version did not finish</p>
      <h2
        id="sw-failed-title"
        className="aakaar-display"
        style={{ margin: '0 0 10px', fontSize: 'clamp(26px, 3.4vw, 34px)' }}
      >
        We could not finish building this version.
      </h2>
      <p style={{ ...noticeText, maxWidth: 560 }}>
        Something got in the way while the site was being assembled. Your earlier versions are safe.
        Restore a ready version from Versions to keep working, or describe what you want changed.
      </p>
      {hasPreview && (
        <p style={{ ...errorText, marginTop: 10 }}>
          The preview below is the last draft, so parts of it may be unfinished.
        </p>
      )}
      <button
        type="button"
        onClick={onTryAgain}
        className="aakaar-focus-ring"
        style={{ ...primaryButton, marginTop: 20 }}
      >
        Try again with changes
      </button>
    </section>
  );
}
