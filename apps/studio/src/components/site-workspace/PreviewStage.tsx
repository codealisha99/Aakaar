'use client';

import { useState } from 'react';
import { useElementWidth } from './use-element-width';
import { DEVICE_PRESETS, type DeviceKey } from './devices';
import { DeviceToggle } from './DeviceToggle';
import { ScaledFrame } from './ScaledFrame';
import { secondaryButton, surface, noticeText } from './styles';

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
    <section aria-label="Site preview" style={{ ...surface, padding: 16 }}>
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: 12,
          marginBottom: 14,
        }}
      >
        <DeviceToggle value={device} onChange={setDevice} />
        <button
          type="button"
          onClick={() => setReloadKey((k) => k + 1)}
          className="aakaar-focus-ring"
          style={{
            ...secondaryButton,
            minHeight: 36,
            padding: '6px 14px',
            fontSize: 13,
          }}
        >
          Refresh preview
        </button>
      </div>
      {note && (
        <p role="status" style={{ ...noticeText, marginBottom: 14 }}>
          {note}
        </p>
      )}
      <div ref={ref} style={{ display: 'flex', justifyContent: 'center', minWidth: 0 }}>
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
