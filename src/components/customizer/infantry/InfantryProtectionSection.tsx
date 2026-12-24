import React from 'react';

import type {
  InfantryArmorKit,
  InfantrySpecialization,
} from '@/types/unit/PersonnelInterfaces';

import { Checkbox } from '@/components/ui/Checkbox';
import { Select } from '@/components/ui/Input';

import { EditorCard } from '../shared/EditorParts';
import { SNEAK_SUIT_MOTIVE_ERROR } from './InfantryBuildTab.logic';

interface InfantryProtectionSectionProps {
  readOnly: boolean;
  armorKit: InfantryArmorKit;
  armorKitOptions: readonly InfantryArmorKit[];
  specialization: InfantrySpecialization;
  specializationOptions: readonly InfantrySpecialization[];
  hasAntiMechTraining: boolean;
  showSneakSuitError: boolean;
  setArmorKit: (kit: InfantryArmorKit) => void;
  setSpecialization: (specialization: InfantrySpecialization) => void;
  setAntiMechTraining: (enabled: boolean) => void;
}

export function InfantryProtectionSection({
  readOnly,
  armorKit,
  armorKitOptions,
  specialization,
  specializationOptions,
  hasAntiMechTraining,
  showSneakSuitError,
  setArmorKit,
  setSpecialization,
  setAntiMechTraining,
}: InfantryProtectionSectionProps): React.ReactElement {
  return (
    <EditorCard title="Protection & Specialization">
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <Select
          variant="compact"
          label="Armor Kit"
          data-build-field="inf-armor-kit"
          error={showSneakSuitError ? SNEAK_SUIT_MOTIVE_ERROR : undefined}
          value={armorKit}
          onChange={(event) =>
            !readOnly && setArmorKit(event.target.value as InfantryArmorKit)
          }
          disabled={readOnly}
        >
          {showSneakSuitError && (
            <option value={armorKit} disabled>
              {armorKit}
            </option>
          )}
          {armorKitOptions.map((kit) => (
            <option key={kit} value={kit}>
              {kit}
            </option>
          ))}
        </Select>
        <Select
          variant="compact"
          label="Specialization"
          value={specialization}
          onChange={(event) =>
            !readOnly &&
            setSpecialization(event.target.value as InfantrySpecialization)
          }
          disabled={readOnly}
          options={specializationOptions.map((value) => ({
            value,
            label: value,
          }))}
        />
        <Checkbox
          className="self-end pb-1.5"
          label="Anti-Mech Training"
          data-build-field="inf-anti-mech"
          checked={hasAntiMechTraining}
          onChange={setAntiMechTraining}
          disabled={readOnly}
        />
      </div>
      <p className="text-text-theme-secondary mt-3 text-xs">
        No per-location armor: damage removes troopers, and the armor kit
        divides it.
      </p>
    </EditorCard>
  );
}
