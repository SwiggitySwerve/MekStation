/**
 * The Structure tab's FrankenMek switch and, while on, the tonnage and structure
 * type of the 'Mech each location came from. The center torso is the 'Mech's
 * own tonnage.
 */
import React from 'react';

import { Select } from '@/components/ui/Input';
import { Stepper } from '@/components/ui/Stepper';
import { Switch } from '@/components/ui/Switch';
import { useUnitStore } from '@/stores/useUnitStore';
import {
  INTERNAL_STRUCTURE_DEFINITIONS,
  type InternalStructureType,
  mapDonorStructureType,
} from '@/types/construction/InternalStructureType';
import {
  getLocationsForConfig,
  MechLocation,
} from '@/types/construction/MechConfigurationSystem';
import { TechBaseMode } from '@/types/construction/TechBaseConfiguration';
import {
  frankenMekRefusal,
  frankenTonnageRange,
} from '@/utils/construction/frankenMek';
import {
  frankenDonorTonnage,
  frankenDonorTypeName,
} from '@/utils/construction/structureCalculations';
import { formatTons } from '@/utils/formatting';
import { isStillUnofficial } from '@/utils/serialization/unofficialRulesLevel';

import type { StructureTabFilteredOptions } from './StructureTabViewTypes';

import { customizerStyles as cs } from '../styles';
import {
  STRUCTURE_CONTROL_WIDTH,
  STRUCTURE_ROW_GRID,
  STRUCTURE_ROW_LABEL,
} from './StructureTabRowLayout';

export function StructureTabFrankenMek({
  readOnly,
  structures,
}: {
  readonly readOnly: boolean;
  /** The structure types the chassis may use. */
  readonly structures: StructureTabFilteredOptions['structures'];
}): React.ReactElement {
  const structure = useUnitStore((s) => s.frankenStructure);
  const tonnage = useUnitStore((s) => s.tonnage);
  const configuration = useUnitStore((s) => s.configuration);
  const isOmni = useUnitStore((s) => s.isOmni);
  const rulesLevel = useUnitStore((s) => s.rulesLevel);
  const unofficial = useUnitStore(isStillUnofficial);
  const setFrankenMek = useUnitStore((s) => s.setFrankenMek);
  const setDonor = useUnitStore((s) => s.setFrankenDonorTonnage);
  const setType = useUnitStore((s) => s.setFrankenStructureType);
  const isMixed = useUnitStore((s) => s.techBaseMode === TechBaseMode.MIXED);
  const refusal = frankenMekRefusal({ isOmni, rulesLevel, unofficial });

  return (
    <div className="space-y-2">
      <Switch
        label="FrankenMek"
        description={
          (!structure && refusal) ||
          "Take each location from a 'Mech of its own tonnage."
        }
        checked={structure !== undefined}
        disabled={readOnly || (!structure && refusal !== undefined)}
        onChange={setFrankenMek}
      />
      {structure && (
        <div role="group" aria-labelledby="donor-heading" className="space-y-2">
          <h5 id="donor-heading" className={cs.text.subsection}>
            Donor Tonnage and Structure
          </h5>
          {getLocationsForConfig(configuration).map((location) => {
            const value = frankenDonorTonnage(
              tonnage,
              structure.locationTonnage ?? {},
              location,
            );
            const { min, max } = frankenTonnageRange(
              structure,
              tonnage,
              configuration,
              location,
            );
            const type = mapDonorStructureType(
              frankenDonorTypeName(structure, location),
            );
            return (
              <div key={location} className={STRUCTURE_ROW_GRID}>
                <span className={STRUCTURE_ROW_LABEL}>{location}</span>
                <div
                  className={`${STRUCTURE_CONTROL_WIDTH} grid grid-cols-2 items-center gap-2`}
                >
                  {location === MechLocation.CENTER_TORSO ? (
                    <p className={`${cs.text.secondary} m-0`}>
                      {formatTons(value, 0)}, set by Tonnage above.
                    </p>
                  ) : (
                    <Stepper
                      label={location}
                      noun={`${location} tonnage`}
                      value={value}
                      min={min}
                      max={max}
                      step={5}
                      disabled={readOnly}
                      className="w-full"
                      onChange={(next) => setDonor(location, next)}
                    />
                  )}
                  <Select
                    variant="compact"
                    aria-label={`${location} Structure`}
                    disabled={readOnly}
                    value={type}
                    onChange={(e) =>
                      setType(location, e.target.value as InternalStructureType)
                    }
                    options={INTERNAL_STRUCTURE_DEFINITIONS.filter(
                      (option) =>
                        isMixed ||
                        option.type === type ||
                        structures.some((each) => each.type === option.type),
                    ).map((option) => ({
                      value: option.type,
                      label: option.name,
                    }))}
                  />
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
