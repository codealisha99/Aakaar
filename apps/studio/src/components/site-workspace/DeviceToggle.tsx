'use client';

import { DEVICE_PRESETS, type DeviceKey } from './devices';
import { secondaryButton, primaryButton } from './styles';

interface Props {
  value: DeviceKey;
  onChange: (device: DeviceKey) => void;
}

export function DeviceToggle({ value, onChange }: Props) {
  return (
    <div
      role="group"
      aria-label="Preview device"
      style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}
    >
      {DEVICE_PRESETS.map((device) => {
        const pressed = device.key === value;
        return (
          <button
            key={device.key}
            type="button"
            aria-pressed={pressed}
            onClick={() => onChange(device.key)}
            className="aakaar-focus-ring"
            style={{
              ...(pressed ? primaryButton : secondaryButton),
              minHeight: 36,
              padding: '6px 14px',
              fontSize: 13,
            }}
          >
            {device.label}
          </button>
        );
      })}
    </div>
  );
}
