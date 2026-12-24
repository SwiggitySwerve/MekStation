import React from 'react';

import { Switch } from '@/components/ui';
import { useAccessibilityStore } from '@/stores/useAccessibilityStore';

export function AccessibilitySettings(): React.ReactElement {
  const highContrast = useAccessibilityStore((s) => s.highContrast);
  const setHighContrast = useAccessibilityStore((s) => s.setHighContrast);
  const reduceMotion = useAccessibilityStore((s) => s.reduceMotion);
  const setReduceMotion = useAccessibilityStore((s) => s.setReduceMotion);

  return (
    <>
      <Switch
        label="High Contrast"
        description="Brighter text and stronger borders"
        checked={highContrast}
        onChange={setHighContrast}
      />

      <Switch
        label="Reduce Motion"
        description="Minimize animations for motion sensitivity"
        checked={reduceMotion}
        onChange={setReduceMotion}
      />
    </>
  );
}
