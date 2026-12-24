import React from 'react';

import type { WeaponFireMode } from '@/types/gameplay';

import {
  fireModeLabel,
  weaponFireModes,
} from '@/utils/gameplay/weaponAttackBuilder';

export interface WeaponModeControlProps {
  readonly weaponId: string;
  readonly weaponName: string;
  readonly mode: WeaponFireMode;
  readonly onModeChange: (mode: WeaponFireMode) => void;
}

function modeButtonClasses(active: boolean, eligible = true): string {
  if (active) {
    return 'border-blue-600 bg-blue-600 text-white';
  }
  if (!eligible) {
    return 'border-border-theme-subtle bg-surface-base text-text-theme-secondary hover:bg-surface-raised';
  }
  return 'border-border-theme-subtle bg-surface-base text-text-theme-primary hover:border-blue-400 hover:text-blue-700';
}

export function WeaponModeControl({
  weaponId,
  weaponName,
  mode,
  onModeChange,
}: WeaponModeControlProps): React.ReactElement {
  const offered = weaponFireModes(weaponId, weaponName);
  const indirectEligible = offered.includes('Indirect');
  const modes: readonly WeaponFireMode[] = offered.length
    ? offered
    : ['Direct', 'Indirect'];

  return (
    <div
      className="border-border-theme-subtle ml-6 inline-flex w-fit overflow-hidden rounded border text-xs"
      role="group"
      aria-label={`${weaponName} fire mode`}
      data-testid={`weapon-mode-control-${weaponId}`}
      data-fire-mode={mode}
      data-indirect-eligible={indirectEligible}
    >
      {modes.map((option, index) => (
        <button
          key={option}
          type="button"
          aria-pressed={mode === option}
          className={`min-h-[28px] px-2 font-semibold ${index > 0 ? 'border-l ' : ''}${modeButtonClasses(
            mode === option,
            option !== 'Indirect' || indirectEligible,
          )}`}
          data-testid={`weapon-mode-${option.toLowerCase()}-${weaponId}`}
          onClick={() => onModeChange(option)}
        >
          {fireModeLabel(option, weaponId, weaponName, offered)}
        </button>
      ))}
    </div>
  );
}
