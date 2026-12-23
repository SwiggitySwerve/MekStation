import React from 'react';

import { useTacticalSettingsStore } from '@/stores/useTacticalSettingsStore';
import { useUIBehaviorStore } from '@/stores/useUIBehaviorStore';

import {
  SettingsSection,
  SettingsSectionProps,
  Toggle,
} from './SettingsShared';

export function UIBehaviorSettings({
  isExpanded,
  onToggle,
  onRef,
}: SettingsSectionProps): React.ReactElement {
  const confirmOnClose = useUIBehaviorStore((s) => s.confirmOnClose);
  const setConfirmOnClose = useUIBehaviorStore((s) => s.setConfirmOnClose);
  const showTooltips = useUIBehaviorStore((s) => s.showTooltips);
  const setShowTooltips = useUIBehaviorStore((s) => s.setShowTooltips);
  const automaticSteps = useTacticalSettingsStore((s) => s.automaticSteps);
  const setAutomaticSteps = useTacticalSettingsStore(
    (s) => s.setAutomaticSteps,
  );

  return (
    <SettingsSection
      id="ui-behavior"
      title="UI Behavior"
      description="Control how the interface behaves"
      isExpanded={isExpanded}
      onToggle={onToggle}
      onRef={onRef}
    >
      <Toggle
        label="Confirm Before Closing"
        description="Show a confirmation when closing tabs with unsaved changes. When off, closing a tab discards them."
        checked={confirmOnClose}
        onChange={setConfirmOnClose}
      />

      <Toggle
        label="Show Tooltips"
        description="Display helpful tooltips on hover"
        checked={showTooltips}
        onChange={setShowTooltips}
      />

      <Toggle
        label="Automatic Battle Steps"
        description="In skirmish and campaign battles, move on by itself when there is nothing to choose. Stops for your next choice, a new injury or a revealed enemy."
        checked={automaticSteps}
        onChange={setAutomaticSteps}
      />
    </SettingsSection>
  );
}
