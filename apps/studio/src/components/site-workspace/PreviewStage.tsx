'use client';

import { useState } from 'react';
import { useElementWidth } from './use-element-width';
import { DEVICE_PRESETS, type DeviceKey } from './devices';
import { DeviceToggle } from './DeviceToggle';
import { ScaledFrame } from './ScaledFrame';
import { button, card, cx, noticeText } from '../ui';

interface Props {
  previewUrl: string;
  siteName: string;
  note?: string;
}

export function PreviewStage({ previewUrl, siteName, note }: Props) {
  const [device, setDevice] = useState<DeviceKey>('desktop');
  const [reloadKey, setReloadKey] = useState(0);
  const { ref, width } = useElementWidth<HTMLDivElement>();
  const preset = DEVICE_PRESETS.find((d) => d.key === device);

  return (
    <section aria-label="Site preview" className={cx(card, 'p-4')}>
      <div className="mb-3.5 flex flex-wrap items-center justify-between gap-3">
        <DeviceToggle value={device} onChange={setDevice} />
        <button
          type="button"
          onClick={() => setReloadKey((k) => k + 1)}
          className={button('ghost', 'sm')}
        >
          Refresh preview
        </button>
      </div>
      {note && (
        <p role="status" className={cx(noticeText, 'mb-3.5')}>
          {note}
        </p>
      )}
      <div ref={ref} className="flex min-w-0 justify-center">
        {preset && (
          <ScaledFrame
            key={`${reloadKey}-${device}`}
            src={previewUrl}
            title={`${siteName}, ${preset.label.toLowerCase()} preview`}
            device={preset}
            availableWidth={width}
          />
        )}
      </div>
    </section>
  );
}
