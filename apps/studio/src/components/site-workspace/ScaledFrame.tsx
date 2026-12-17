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
      className="max-w-full overflow-hidden rounded-md border border-line bg-white shadow-[0_18px_40px_-28px_rgb(27_30_79/0.35)]"
      style={{ width: device.width * scale, height: device.height * scale }}
    >
      <iframe
        src={src}
        title={title}
        sandbox="allow-scripts allow-same-origin allow-forms allow-popups"
        className="block origin-top-left border-0"
        style={{ width: device.width, height: device.height, transform: `scale(${scale})` }}
      />
    </div>
  );
}
