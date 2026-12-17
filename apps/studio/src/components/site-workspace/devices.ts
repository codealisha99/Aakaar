export type DeviceKey = 'desktop' | 'tablet' | 'mobile';

export interface DevicePreset {
  key: DeviceKey;
  label: string;
  width: number;
  height: number;
}

/** Native viewport sizes the preview is rendered at, then scaled down to fit the stage. */
export const DEVICE_PRESETS: readonly DevicePreset[] = [
  { key: 'desktop', label: 'Desktop', width: 1280, height: 1160 }, // tall so the scaled preview fills the stage
  { key: 'tablet', label: 'Tablet', width: 820, height: 1080 },
  { key: 'mobile', label: 'Mobile', width: 390, height: 844 },
];
