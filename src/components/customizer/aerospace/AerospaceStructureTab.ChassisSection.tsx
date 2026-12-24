import React, { useMemo } from 'react';

import { Checkbox } from '@/components/ui/Checkbox';
import { Select } from '@/components/ui/Input';
import { useAerospaceStore } from '@/stores/useAerospaceStore';
import { TechBase } from '@/types/enums/TechBase';
import { AerospaceSubType } from '@/types/unit/AerospaceInterfaces';
import { formatTons } from '@/utils/formatting';

import { DerivedValue } from '../shared/EditorParts';
import { customizerStyles as cs } from '../styles';
import { SelectOptions, toSelectOptions } from '../tabs/SelectOptions';
import {
  getAerospaceTonnageOptions,
  SUBTYPE_OPTIONS,
} from './AerospaceStructureTab.constants';
import { FixedWingSupportFields } from './FixedWingSupportFields';

interface ChassisSectionProps {
  readOnly: boolean;
}

export function AerospaceTonnageField({
  readOnly,
}: ChassisSectionProps): React.ReactElement {
  const tonnage = useAerospaceStore((s) => s.tonnage);
  const aerospaceSubType = useAerospaceStore((s) => s.aerospaceSubType);
  const setTonnage = useAerospaceStore((s) => s.setTonnage);
  const tonnageSelectOptions = useMemo(
    () =>
      toSelectOptions(
        getAerospaceTonnageOptions(aerospaceSubType, tonnage),
        formatTons,
      ),
    [aerospaceSubType, tonnage],
  );

  return (
    <Select
      variant="compact"
      label="Tonnage"
      value={tonnage}
      onChange={(event) => setTonnage(Number(event.target.value))}
      disabled={readOnly}
      data-testid="aerospace-tonnage-select"
    >
      <SelectOptions options={tonnageSelectOptions} />
    </Select>
  );
}

export function ChassisSection({
  readOnly,
}: ChassisSectionProps): React.ReactElement {
  const techBase = useAerospaceStore((s) => s.techBase);
  const aerospaceSubType = useAerospaceStore((s) => s.aerospaceSubType);
  const isOmni = useAerospaceStore((s) => s.isOmni);
  const isFixedWingSupport = useAerospaceStore((s) => s.isFixedWingSupport);

  const weightClass = useAerospaceStore((s) => s.weightClass);

  const setAerospaceSubType = useAerospaceStore((s) => s.setAerospaceSubType);
  const setIsOmni = useAerospaceStore((s) => s.setIsOmni);

  return (
    <section data-testid="aerospace-chassis-section">
      <h3 className={cs.text.sectionTitle}>Chassis</h3>

      <div className="space-y-4">
        <Select
          variant="compact"
          label="Unit Sub-Type"
          value={aerospaceSubType}
          onChange={(event) =>
            setAerospaceSubType(event.target.value as AerospaceSubType)
          }
          disabled={readOnly || isFixedWingSupport}
          data-testid="aerospace-subtype-select"
        >
          <SelectOptions options={SUBTYPE_OPTIONS} />
        </Select>

        {isFixedWingSupport && <FixedWingSupportFields readOnly={readOnly} />}
        {!isFixedWingSupport && <AerospaceTonnageField readOnly={readOnly} />}

        <DerivedValue label="Weight Class">{weightClass}</DerivedValue>

        <DerivedValue label="Tech Base">
          {techBase === TechBase.INNER_SPHERE ? 'Inner Sphere' : 'Clan'}
        </DerivedValue>

        <Checkbox
          label="OmniFighter"
          description="OmniFighters can swap pod-mounted equipment between missions"
          checked={isOmni}
          onChange={setIsOmni}
          disabled={readOnly}
          data-testid="aerospace-omni-checkbox"
        />
      </div>
    </section>
  );
}
