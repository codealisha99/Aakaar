import { statusLabel } from '../../lib/site-progress';
import { cx } from '../ui';

export function StatusPill({ status }: { status: string }) {
  const tone =
    status === 'completed'
      ? 'bg-olive text-white'
      : status === 'failed'
        ? 'bg-danger-soft text-danger'
        : 'bg-olive-soft text-olive';
  return (
    <span
      data-testid="site-status"
      className={cx(
        'inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-[11px] py-1 text-xs font-semibold',
        tone,
      )}
    >
      <span aria-hidden="true" className="size-1.5 rounded-full bg-current" />
      {statusLabel(status)}
    </span>
  );
}
