import { button, card, cx, display, errorText, eyebrow, noticeText } from '../ui';

interface Props {
  onTryAgain: () => void;
  hasPreview: boolean;
}

export function FailedNotice({ onTryAgain, hasPreview }: Props) {
  return (
    <section
      aria-labelledby="sw-failed-title"
      className={cx(card, 'p-[clamp(20px,3vw,32px)]', hasPreview && 'mb-5')}
    >
      <p className={eyebrow}>This version did not finish</p>
      <h2 id="sw-failed-title" className={cx(display, 'mb-2.5 text-[clamp(26px,3.4vw,34px)]')}>
        We could not finish building this version.
      </h2>
      <p className={cx(noticeText, 'max-w-[560px]')}>
        Something got in the way while the site was being assembled. Your earlier versions are safe.
        Restore a ready version from Versions to keep working, or describe what you want changed.
      </p>
      {hasPreview && (
        <p className={cx(errorText, 'mt-2.5')}>
          The preview below is the last draft, so parts of it may be unfinished.
        </p>
      )}
      <button type="button" onClick={onTryAgain} className={cx(button('olive'), 'mt-5')}>
        Try again with changes
      </button>
    </section>
  );
}
