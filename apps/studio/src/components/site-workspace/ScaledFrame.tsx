'use client';

import type { DevicePreset } from './devices';

interface Props {
  src: string;
  title: string;
  device: DevicePreset;
  /** Width of the stage the frame must fit inside. 0 until measured. */
  availableWidth: number;
}

/**
 * Renders the site at its native device size and scales it down with a transform, so the
 * layout inside is real (media queries fire at the device width) instead of merely narrowed.
 */
export function ScaledFrame({ src, title, device, availableWidth }: Props) {
  const scale = availableWidth > 0 ? Math.min(1, availableWidth / device.width) : 1;

  return (
    <div
      style={{
        width: device.width * scale,
        height: device.height * scale,
        maxWidth: '100%',
        overflow: 'hidden',
        backgroundColor: '#fff',
        border: '1px solid var(--border-hairline)',
        borderRadius: 'var(--radius-md)',
        boxShadow: '0 18px 40px -28px rgba(24, 24, 22, 0.35)',
      }}
    >
      <iframe
        src={src}
        title={title}
        sandbox="allow-scripts allow-same-origin allow-forms allow-popups"
        style={{
          display: 'block',
          width: device.width,
          height: device.height,
          border: 0,
          transform: `scale(${scale})`,
          transformOrigin: 'top left',
        }}
      />
    </div>
  );
}
