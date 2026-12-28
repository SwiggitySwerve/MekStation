import React from 'react';

import { Badge, choiceClasses } from '@/components/ui';
import { AppIcon } from '@/components/ui/AppIcon';

import { CreationMode, MODE_INFO } from './WizardTypes';

// =============================================================================
// Sub-Components
// =============================================================================

interface ModeCardProps {
  mode: CreationMode;
  isSelected: boolean;
  onClick: () => void;
}

function ModeCard({
  mode,
  isSelected,
  onClick,
}: ModeCardProps): React.ReactElement {
  const info = MODE_INFO[mode];

  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={isSelected}
      className={`rounded-box flex w-full flex-col items-start p-4 text-left ${choiceClasses(isSelected)}`}
    >
      <span
        className={`mb-1 flex items-center gap-2 ${isSelected ? 'text-accent' : 'text-text-theme-primary'}`}
      >
        <AppIcon name={info.icon} size="control" />
        <span className="font-semibold">{info.title}</span>
      </span>

      <span className="text-text-theme-secondary block text-sm">
        {info.description}
      </span>

      {mode === 'statblock' && (
        <Badge variant="amber" size="sm" className="mt-2">
          No Persistence
        </Badge>
      )}
    </button>
  );
}

// =============================================================================
// ModeSelectionStep
// =============================================================================

interface ModeSelectionStepProps {
  selectedMode: CreationMode | null;
  onModeSelect: (mode: CreationMode) => void;
}

export function ModeSelectionStep({
  selectedMode,
  onModeSelect,
}: ModeSelectionStepProps): React.ReactElement {
  return (
    <div className="space-y-4">
      <h3 className="text-text-theme-primary text-center font-semibold">
        Choose Creation Mode
      </h3>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        {(Object.keys(MODE_INFO) as CreationMode[]).map((mode) => (
          <ModeCard
            key={mode}
            mode={mode}
            isSelected={selectedMode === mode}
            onClick={() => onModeSelect(mode)}
          />
        ))}
      </div>
    </div>
  );
}
