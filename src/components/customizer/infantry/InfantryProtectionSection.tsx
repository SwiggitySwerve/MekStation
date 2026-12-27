import React from 'react';

import type {
  InfantryArmorKit,
  InfantrySpecialization,
} from '@/types/unit/PersonnelInterfaces';

import { Select } from '@/components/ui/Input';

import { CheckField, EditorCard, FieldGrid } from '../shared/EditorParts';
import {
  SNEAK_SUIT_MOTIVE_ERROR,
  type InfantryProtectionControls,
} from './InfantryBuildTab.logic';

interface InfantryProtectionSectionProps extends InfantryProtectionControls {
  readOnly: boolean;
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
      <FieldGrid>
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
        <CheckField
          label="Anti-'Mech Training"
          data-build-field="inf-anti-mech"
          checked={hasAntiMechTraining}
          onChange={setAntiMechTraining}
          disabled={readOnly}
        />
      </FieldGrid>
      <p className="text-text-theme-secondary mt-3 text-xs">
        No per-location armor: damage removes troopers, and the armor kit
        divides it.
      </p>
    </EditorCard>
  );
}
