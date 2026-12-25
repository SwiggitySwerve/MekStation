/** The choice controls of the Settings page. */

import React from 'react';

import { ACCENT_COLOR_CSS } from '@/constants/appearance';
import { AccentColor, UITheme } from '@/stores/useAppearanceStore';

import { UI_THEME_INFO } from './SettingsShared.constants';

/** One of a few choices; the chosen one is framed in the accent. */
export function ChoiceTile({
  label,
  selected,
  onSelect,
  children,
}: {
  label: string;
  selected: boolean;
  onSelect: () => void;
  /** A swatch before the name. */
  children?: React.ReactNode;
}): React.ReactElement {
  return (
    <button
      type="button"
      onClick={onSelect}
      aria-pressed={selected}
      className={`focus:ring-accent focus:ring-offset-surface-base flex min-h-11 items-center gap-2 rounded-md border-2 p-2 text-left transition-all focus:ring-2 focus:ring-offset-2 focus:outline-none ${
        selected
          ? 'border-accent bg-accent-muted'
          : 'border-border-theme hover:border-border-theme-strong bg-surface-raised/30'
      }`}
    >
      {children}
      <span className="text-text-theme-primary text-sm font-medium">
        {label}
      </span>
    </button>
  );
}

/**
 * Color picker for accent colors
 */
export function AccentColorPicker({
  value,
  onChange,
}: {
  value: AccentColor;
  onChange: (color: AccentColor) => void;
}): React.ReactElement {
  const colors: { value: AccentColor; label: string }[] = [
    { value: 'amber', label: 'Amber' },
    { value: 'cyan', label: 'Cyan' },
    { value: 'emerald', label: 'Emerald' },
    { value: 'rose', label: 'Rose' },
    { value: 'violet', label: 'Violet' },
    { value: 'blue', label: 'Blue' },
  ];

  return (
    <div>
      <div className="text-text-theme-primary mb-2 text-sm font-medium">
        Accent Color
      </div>
      <div className="text-text-theme-secondary mb-3 text-xs">
        Choose the color for highlights, selected controls, and focus outlines.
      </div>
      <div className="flex flex-wrap gap-4">
        {colors.map((color) => (
          <button
            key={color.value}
            onClick={() => onChange(color.value)}
            className={`focus:ring-accent focus:ring-offset-surface-base h-11 w-11 rounded-lg transition-all duration-150 focus:ring-2 focus:ring-offset-2 focus:outline-none ${
              value === color.value
                ? 'scale-125 border-2 border-white shadow-xl ring-4 ring-white/50'
                : 'border-border-theme hover:border-border-theme-strong border-2 hover:scale-110'
            }`}
            style={{ backgroundColor: ACCENT_COLOR_CSS[color.value].primary }}
            aria-label={color.label}
            aria-pressed={value === color.value}
            title={color.label}
          />
        ))}
      </div>
    </div>
  );
}

export function UIThemePicker({
  value,
  onChange,
}: {
  value: UITheme;
  onChange: (theme: UITheme) => void;
}): React.ReactElement {
  const themes = Object.keys(UI_THEME_INFO) as UITheme[];

  return (
    <div>
      <div className="text-text-theme-primary mb-2 text-sm font-medium">
        UI Theme
      </div>
      <div className="text-text-theme-secondary mb-3 text-xs">
        Choose colors for app surfaces and borders. Equipment category colors
        stay consistent.
      </div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
        {themes.map((theme) => {
          const info = UI_THEME_INFO[theme];

          return (
            <ChoiceTile
              key={theme}
              label={info.name}
              selected={value === theme}
              onSelect={() => onChange(theme)}
            >
              <span
                aria-hidden="true"
                className={`flex h-6 w-10 shrink-0 gap-0.5 rounded border p-0.5 ${info.preview}`}
                style={{
                  backgroundColor: 'var(--surface-deep)',
                  borderColor: 'var(--border-default)',
                }}
              >
                <span
                  className="w-1/4 rounded-sm"
                  style={{ backgroundColor: 'var(--surface-base)' }}
                />
                <span
                  className="flex-1 rounded-sm"
                  style={{ backgroundColor: 'var(--surface-raised)' }}
                />
                <span
                  className="w-1 rounded-sm"
                  style={{ backgroundColor: 'var(--border-strong)' }}
                />
              </span>
            </ChoiceTile>
          );
        })}
      </div>
    </div>
  );
}
