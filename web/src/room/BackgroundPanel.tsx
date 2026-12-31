import { Ban, CircleDashed, Droplets } from 'lucide-react';
import type { Effect } from './useBackgroundEffect';

const OPTIONS: { value: Effect; label: string }[] = [
  { value: 'none', label: 'None' },
  { value: 'light', label: 'Light blur' },
  { value: 'blur', label: 'Strong blur' },
  { value: 'office', label: 'Office' },
];
const ICONS = { none: Ban, light: CircleDashed, blur: Droplets };

interface Props {
  effect: Effect;
  supported: boolean;
  cameraOn: boolean;
  busy: boolean;
  onEffect: (effect: Effect) => void;
}

export function BackgroundPanel({ effect, supported, cameraOn, busy, onEffect }: Props) {
  return (
    <div className="settings stack">
      <div className="backgrounds" role="group" aria-label="Background">
        {OPTIONS.map(({ value, label }) => {
          const Icon = value === 'office' ? null : ICONS[value];
          return (
            <button key={value} className="background" aria-pressed={effect === value} disabled={!supported || !cameraOn || busy} onClick={() => onEffect(value)}>
              {Icon ? <span className="swatch"><Icon size={26} aria-hidden /></span> : <img className="swatch" src="/office-background.jpg" alt="" />}
              {label}
            </button>
          );
        })}
      </div>
      {!supported ? <p className="muted">This browser can’t change backgrounds.</p>
        : !cameraOn ? <p className="muted">Turn your camera on to change your background.</p>
          : <p className="muted">{busy ? 'Applying…' : 'If your computer slows down, choose None.'}</p>}
    </div>
  );
}
