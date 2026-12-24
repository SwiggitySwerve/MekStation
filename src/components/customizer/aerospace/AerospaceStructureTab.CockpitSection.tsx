import React from 'react';

import { Checkbox } from '@/components/ui/Checkbox';
import { Select } from '@/components/ui/Input';
import { Stepper } from '@/components/ui/Stepper';
import { useAerospaceStore } from '@/stores/useAerospaceStore';
import {
  AerospaceCockpitType,
  AerospaceSubType,
} from '@/types/unit/AerospaceInterfaces';

import { customizerStyles as cs } from '../styles';
import { SelectOptions } from '../tabs/SelectOptions';
import { COCKPIT_TYPE_OPTIONS } from './AerospaceStructureTab.constants';

interface CockpitSectionProps {
  readOnly: boolean;
}

export function CockpitSection({
  readOnly,
}: CockpitSectionProps): React.ReactElement {
  const structuralIntegrity = useAerospaceStore((s) => s.structuralIntegrity);
  // Fighter SI is derived (Aero.java:804-808); only small craft keep an
  // explicit value, so only they get an editable stepper.
  const siDerived = useAerospaceStore(
    (s) => s.aerospaceSubType !== AerospaceSubType.SMALL_CRAFT,
  );
  const siLocked = readOnly || siDerived;
  const cockpitType = useAerospaceStore((s) => s.cockpitType);
  const hasReinforcedCockpit = useAerospaceStore((s) => s.hasReinforcedCockpit);
  const hasEjectionSeat = useAerospaceStore((s) => s.hasEjectionSeat);

  const setStructuralIntegrity = useAerospaceStore(
    (s) => s.setStructuralIntegrity,
  );
  const setCockpitType = useAerospaceStore((s) => s.setCockpitType);
  const setReinforcedCockpit = useAerospaceStore((s) => s.setReinforcedCockpit);
  const setEjectionSeat = useAerospaceStore((s) => s.setEjectionSeat);

  return (
    <section data-testid="aerospace-cockpit-section">
      <h3 className={cs.text.sectionTitle}>Structure & Cockpit</h3>

      <div className="space-y-4">
        <div>
          <div className={cs.text.label}>Structural Integrity</div>
          <div className="mt-1">
            <Stepper
              label="Structural Integrity"
              value={structuralIntegrity}
              min={1}
              onChange={setStructuralIntegrity}
              disabled={siLocked}
              testIds={{
                decrease: 'aerospace-si-decrease',
                input: 'aerospace-si-input',
                increase: 'aerospace-si-increase',
              }}
            />
          </div>
          {siDerived && (
            <p
              className="text-text-theme-secondary mt-1 text-xs"
              data-testid="aerospace-si-derived-note"
            >
              Derived from the chassis and thrust.
            </p>
          )}
        </div>

        <Select
          variant="compact"
          label="Cockpit Type"
          value={cockpitType}
          onChange={(event) =>
            setCockpitType(event.target.value as AerospaceCockpitType)
          }
          disabled={readOnly}
          data-testid="aerospace-cockpit-type-select"
        >
          <SelectOptions options={COCKPIT_TYPE_OPTIONS} />
        </Select>

        <div className="space-y-1">
          <Checkbox
            label="Reinforced Cockpit"
            checked={hasReinforcedCockpit}
            onChange={setReinforcedCockpit}
            disabled={readOnly}
          />
          <Checkbox
            label="Ejection Seat"
            checked={hasEjectionSeat}
            onChange={setEjectionSeat}
            disabled={readOnly}
          />
        </div>
      </div>
    </section>
  );
}
