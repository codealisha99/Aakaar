import { statusLabel } from '../../lib/site-progress';

export function StatusPill({ status }: { status: string }) {
  const live = status === 'completed';
  const failed = status === 'failed';
  return (
    <span
      data-testid="site-status"
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 6,
        padding: '4px 11px',
        borderRadius: 999,
        fontSize: 12,
        fontWeight: 600,
        backgroundColor: live
          ? 'var(--accent-olive)'
          : failed
            ? 'var(--danger-soft)'
            : 'var(--accent-olive-soft)',
        color: live ? '#FAF9F6' : failed ? 'var(--danger)' : 'var(--accent-olive)',
        whiteSpace: 'nowrap',
      }}
    >
      <span
        aria-hidden="true"
        style={{
          width: 6,
          height: 6,
          borderRadius: 999,
          backgroundColor: 'currentColor',
        }}
      />
      {statusLabel(status)}
    </span>
  );
}
