/**
 * The Structure tab's FrankenMek switch and, while on, the tonnage of the 'Mech
 * each location came from. The center torso is the 'Mech's own tonnage.
 */
import React from 'react';

import { Stepper } from '@/components/ui/Stepper';
import { Switch } from '@/components/ui/Switch';
import { useUnitStore } from '@/stores/useUnitStore';
import {
  getLocationsForConfig,
  MechLocation,
} from '@/types/construction/MechConfigurationSystem';
import {
  frankenMekRefusal,
  frankenTonnageRange,
} from '@/utils/construction/frankenMek';
import { frankenDonorTonnage } from '@/utils/construction/structureCalculations';
import { formatTons } from '@/utils/formatting';
import { isStillUnofficial } from '@/utils/serialization/unofficialRulesLevel';

import { customizerStyles as cs } from '../styles';
import {
  STRUCTURE_CONTROL_WIDTH,
  STRUCTURE_HELP,
  STRUCTURE_ROW_GRID,
  STRUCTURE_ROW_LABEL,
} from './StructureTabRowLayout';

export function StructureTabFrankenMek({
  readOnly,
}: {
  readonly readOnly: boolean;
}): React.ReactElement {
  const structure = useUnitStore((s) => s.frankenStructure);
  const tonnage = useUnitStore((s) => s.tonnage);
  const configuration = useUnitStore((s) => s.configuration);
  const isOmni = useUnitStore((s) => s.isOmni);
  const rulesLevel = useUnitStore((s) => s.rulesLevel);
  const unofficial = useUnitStore(isStillUnofficial);
  const setFrankenMek = useUnitStore((s) => s.setFrankenMek);
  const setDonor = useUnitStore((s) => s.setFrankenDonorTonnage);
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
        <div
          role="group"
          aria-labelledby="donor-tonnage-heading"
          className="space-y-2"
        >
          <h5 id="donor-tonnage-heading" className={cs.text.subsection}>
            Donor Tonnage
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
            return (
              <div key={location} className={STRUCTURE_ROW_GRID}>
                <span className={STRUCTURE_ROW_LABEL}>{location}</span>
                {location === MechLocation.CENTER_TORSO ? (
                  <p className={`${STRUCTURE_HELP} m-0`}>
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
                    className={STRUCTURE_CONTROL_WIDTH}
                    onChange={(next) => setDonor(location, next)}
                  />
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
