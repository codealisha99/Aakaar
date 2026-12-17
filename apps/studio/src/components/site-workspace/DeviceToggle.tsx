'use client';

import { DEVICE_PRESETS, type DeviceKey } from './devices';
import { button } from '../ui';

interface Props {
  value: DeviceKey;
  onChange: (device: DeviceKey) => void;
}

export function DeviceToggle({ value, onChange }: Props) {
  return (
    <div role="group" aria-label="Preview device" className="flex flex-wrap gap-1.5">
      {DEVICE_PRESETS.map((device) => {
        const pressed = device.key === value;
        return (
          <button
            key={device.key}
            type="button"
            aria-pressed={pressed}
            onClick={() => onChange(device.key)}
            className={button(pressed ? 'olive' : 'ghost', 'sm')}
          >
            {device.label}
          </button>
        );
      })}
    </div>
  );
}
