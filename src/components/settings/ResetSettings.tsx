import React, { useEffect, useRef, useState } from 'react';

import { Button, ConfirmDialog } from '@/components/ui';
import { useAccessibilityStore } from '@/stores/useAccessibilityStore';
import { useAppearanceStore } from '@/stores/useAppearanceStore';
import { useCustomizerSettingsStore } from '@/stores/useCustomizerSettingsStore';
import { useTacticalSettingsStore } from '@/stores/useTacticalSettingsStore';
import { useUIBehaviorStore } from '@/stores/useUIBehaviorStore';

export function ResetSettings(): React.ReactElement {
  // Each focused store owns its own reset; trigger all of them so
  // "reset all settings" covers every setting.
  const resetAppearance = useAppearanceStore((s) => s.resetToDefaults);
  const resetCustomizer = useCustomizerSettingsStore((s) => s.resetToDefaults);
  const resetAccessibility = useAccessibilityStore((s) => s.resetToDefaults);
  const resetUIBehavior = useUIBehaviorStore((s) => s.resetToDefaults);
  const resetTactical = useTacticalSettingsStore((s) => s.resetToDefaults);
  const [isConfirming, setIsConfirming] = useState(false);
  const pending = useRef(false);

  const dismiss = () => {
    pending.current = false;
    setIsConfirming(false);
  };

  useEffect(
    () => () => {
      pending.current = false;
    },
    [],
  );

  const handleReset = () => {
    if (!pending.current) return;
    dismiss();
    resetAppearance();
    resetCustomizer();
    resetAccessibility();
    resetUIBehavior();
    resetTactical();
  };

  return (
    <div className="flex flex-wrap items-center justify-between gap-4">
      <p className="text-text-theme-secondary text-sm">
        Restore all settings to their default values.
      </p>
      <Button
        variant="danger"
        onClick={() => {
          pending.current = true;
          setIsConfirming(true);
        }}
      >
        Reset All Settings
      </Button>
      <ConfirmDialog
        topLayer
        isOpen={isConfirming}
        title="Reset All Settings?"
        confirmLabel="Reset Settings"
        onCancel={dismiss}
        onConfirm={handleReset}
      >
        Restore all settings to their default values? This cannot be undone.
      </ConfirmDialog>
    </div>
  );
}
