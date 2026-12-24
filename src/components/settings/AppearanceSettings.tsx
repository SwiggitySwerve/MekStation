import React from 'react';

import { Button, Notice, Select } from '@/components/ui';
import {
  useAppearanceStore,
  FontSize,
  AnimationLevel,
} from '@/stores/useAppearanceStore';

import {
  SettingsSection,
  SettingsSectionProps,
  AccentColorPicker,
  UIThemePicker,
} from './SettingsShared';

export function AppearanceSettings({
  isExpanded,
  onToggle,
  onRef,
}: SettingsSectionProps): React.ReactElement {
  const initDraftAppearance = useAppearanceStore((s) => s.initDraftAppearance);
  const saveOtherAppearance = useAppearanceStore((s) => s.saveOtherAppearance);
  const hasUnsavedOtherAppearance = useAppearanceStore(
    (s) => s.hasUnsavedOtherAppearance,
  );

  const draftAppearance = useAppearanceStore((s) => s.draftAppearance);
  const savedAccentColor = useAppearanceStore((s) => s.accentColor);
  const savedUITheme = useAppearanceStore((s) => s.uiTheme);
  const savedFontSize = useAppearanceStore((s) => s.fontSize);
  const savedAnimationLevel = useAppearanceStore((s) => s.animationLevel);

  const effectiveAccentColor = draftAppearance?.accentColor ?? savedAccentColor;
  const effectiveUITheme = draftAppearance?.uiTheme ?? savedUITheme;
  const effectiveFontSize = draftAppearance?.fontSize ?? savedFontSize;
  const effectiveAnimationLevel =
    draftAppearance?.animationLevel ?? savedAnimationLevel;

  const setAccentColor = useAppearanceStore((s) => s.setAccentColor);
  const setUITheme = useAppearanceStore((s) => s.setUITheme);
  const [colorSaveFailed, setColorSaveFailed] = React.useState(false);
  const saveColor = (update: () => void) => {
    try {
      update();
      setColorSaveFailed(false);
    } catch {
      setColorSaveFailed(true);
    }
  };
  const setDraftFontSize = useAppearanceStore((s) => s.setDraftFontSize);
  const setDraftAnimationLevel = useAppearanceStore(
    (s) => s.setDraftAnimationLevel,
  );

  React.useEffect(() => {
    initDraftAppearance();
  }, [initDraftAppearance]);

  return (
    <SettingsSection
      id="appearance"
      title="Appearance"
      description="Colors apply immediately and save automatically on this device. Preview and save font and motion changes below."
      isExpanded={isExpanded}
      onToggle={onToggle}
      onRef={onRef}
    >
      <UIThemePicker
        value={effectiveUITheme}
        onChange={(theme) => saveColor(() => setUITheme(theme))}
      />
      <AccentColorPicker
        value={effectiveAccentColor}
        onChange={(color) => saveColor(() => setAccentColor(color))}
      />
      {colorSaveFailed ? (
        <Notice
          action={
            <Button
              size="sm"
              onClick={() => saveColor(() => setUITheme(effectiveUITheme))}
            >
              Retry saving colors
            </Button>
          }
        >
          Couldn’t save colors on this device. Your changes apply for this
          session.
        </Notice>
      ) : (
        <p role="status" className="text-text-theme-secondary text-sm">
          Colors save automatically on this device.
        </p>
      )}

      <Select
        label="Font Size"
        description="Base font size for the application"
        value={effectiveFontSize}
        onChange={(event) => setDraftFontSize(event.target.value as FontSize)}
        options={[
          { value: 'small', label: 'Small (14px)' },
          { value: 'medium', label: 'Medium (16px)' },
          { value: 'large', label: 'Large (18px)' },
        ]}
      />

      <Select
        label="Animation Level"
        description="Control the amount of motion and transitions"
        value={effectiveAnimationLevel}
        onChange={(event) =>
          setDraftAnimationLevel(event.target.value as AnimationLevel)
        }
        options={[
          { value: 'full', label: 'Full - All animations enabled' },
          {
            value: 'reduced',
            label: 'Reduced - No battle motion effects',
          },
          { value: 'none', label: 'None - Disable all animations' },
        ]}
      />

      <div className="border-border-theme-subtle border-t pt-4">
        <div className="flex items-center justify-between">
          <div className="text-text-theme-secondary text-sm">
            {hasUnsavedOtherAppearance
              ? 'You have unsaved appearance changes'
              : 'Appearance settings saved'}
          </div>
          <Button
            variant="primary"
            onClick={saveOtherAppearance}
            disabled={!hasUnsavedOtherAppearance}
          >
            Save Appearance
          </Button>
        </div>
      </div>
    </SettingsSection>
  );
}
