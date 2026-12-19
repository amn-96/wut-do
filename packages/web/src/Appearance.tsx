import { useEffect, useState } from 'react';
import { PALETTES, type PaletteId, seedOf, swatch } from './palette';
import type { Settings } from './settings';
import { useSystemAccent } from './theme';
import { Choice, Field, Select } from './ui';

const HEX = /^#[0-9a-f]{6}$/i;
const CHANNELS = ['Red', 'Green', 'Blue'] as const;
const channels = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const toHex = (rgb: number[]) => `#${rgb.map((c) => c.toString(16).padStart(2, '0')).join('')}`;

function ColorPicker({ value, onChange }: { value: string; onChange: (hex: string) => void }) {
  const [typed, setTyped] = useState(value);
  useEffect(() => setTyped(value), [value]);
  const rgb = channels(value);
  return (
    <div className="color-picker">
      <label className="field">
        <span className="color-dot" style={{ background: value }} />
        <input value={typed} maxLength={7} spellCheck={false} aria-label="Color code" onChange={(e) => {
          const hex = e.target.value.startsWith('#') ? e.target.value : `#${e.target.value}`;
          setTyped(hex);
          if (HEX.test(hex)) onChange(hex.toLowerCase());
        }} />
      </label>
      {CHANNELS.map((name, i) => (
        <label key={name} className="color-channel">
          <span>{name[0]}</span>
          <input type="range" min={0} max={255} value={rgb[i]} aria-label={name} onChange={(e) => onChange(toHex(rgb.map((c, j) => (j === i ? Number(e.target.value) : c))))} />
          <span className="value">{rgb[i]}</span>
        </label>
      ))}
    </div>
  );
}

/** Theme, palette and custom color. `materialYou` false (the hub, a browser) leaves out the system-accent palette. */
export function AppearanceFields({ settings, set, materialYou = true }: { settings: Settings; set: (patch: Partial<Settings>) => void; materialYou?: boolean }) {
  const accent = useSystemAccent();
  const ids = (Object.keys(PALETTES) as PaletteId[]).filter((id) => materialYou || id !== 'dynamic');
  // The current palette first, then the rest in their groups' order.
  const palettes = ids.sort((a, b) => Number(b === settings.palette) - Number(a === settings.palette)).map((id) => ({ id, label: PALETTES[id].name, swatch: swatch(id, seedOf(id, settings.customColor, accent)) }));
  const fixedMode = 'fixed' in PALETTES[settings.palette];
  return (
    <>
      <Field label="Theme">
        <div className={fixedMode ? 'disabled' : ''}><Choice label="Theme" cols={3} value={fixedMode ? ('' as Settings['theme']) : settings.theme} onChange={(theme) => set({ theme })} options={[{ id: 'light', label: 'Light', icon: 'light_mode' }, { id: 'dark', label: 'Dark', icon: 'dark_mode' }, { id: 'system', label: 'System', icon: 'brightness_auto' }]} /></div>
      </Field>
      <Field label="Color"><Select label="Color" value={settings.palette} onChange={(palette) => set({ palette })} options={palettes} /></Field>
      {settings.palette === 'custom' && <Field label="Custom color"><ColorPicker value={settings.customColor} onChange={(customColor) => set({ customColor })} /></Field>}
    </>
  );
}
