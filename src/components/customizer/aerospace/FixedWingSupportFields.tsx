import React from 'react';

import { Input, Select } from '@/components/ui/Input';
import { useAerospaceStore } from '@/stores/useAerospaceStore';
import {
  getFixedWingSupportLimits,
  getFixedWingSupportFireControl,
} from '@/utils/construction/aerospace/fixedWingSupport';
import { formatTons } from '@/utils/formatting';
import { formatTonnage } from '@/utils/physical/tonnage';

import { DerivedValue, FieldGrid, SetOnTab } from '../shared/EditorParts';
import { useDesignTonnageInput } from '../shared/useDesignTonnageInput';
import { customizerStyles as cs } from '../styles';
import { SelectOptions } from '../tabs/SelectOptions';
import {
  FWS_TECH_RATING_OPTIONS,
  getFwsArmorIdentitySummary,
  getPreservedNumberOptions,
} from './fwsArmorTabPresentation';

export function FixedWingSupportTonnageField({
  readOnly,
}: {
  readOnly: boolean;
}): React.ReactElement {
  const tonnage = useAerospaceStore((s) => s.tonnage);
  const setTonnage = useAerospaceStore((s) => s.setTonnage);
  const limits = getFixedWingSupportLimits(tonnage);
  const input = useDesignTonnageInput(tonnage, setTonnage);
  return (
    <Input
      variant="compact"
      label="Fixed-Wing Support Tonnage"
      description={`Greater than ${formatTonnage(limits.minTonnageExclusive)} to ${formatTons(limits.maxTonnage, 0)}; large above ${formatTons(limits.largeThreshold, 0)}.`}
      type="number"
      disabled={readOnly}
      min={limits.minTonnageExclusive}
      max={limits.maxTonnage}
      step="any"
      data-testid="aerospace-support-tonnage-input"
      {...input}
    />
  );
}

/** Fixed-wing support source facts, inside the existing chassis section. */
export function FixedWingSupportFields({
  readOnly,
}: {
  readOnly: boolean;
}): React.ReactElement {
  const tonnage = useAerospaceStore((s) => s.tonnage);
  const armorType = useAerospaceStore((s) => s.armorType);
  const usesBarArmor = useAerospaceStore((s) => s.usesBarArmor);
  const barRating = useAerospaceStore((s) => s.barRating);
  const barMaterialRating = useAerospaceStore((s) => s.barMaterialRating);
  const armorTypeByArc = useAerospaceStore((s) => s.armorTypeByArc);
  const structuralTechRating = useAerospaceStore((s) => s.structuralTechRating);
  const engineTechRating = useAerospaceStore((s) => s.engineTechRating);
  const armorTechRating = useAerospaceStore((s) => s.armorTechRating);
  const equipment = useAerospaceStore((s) => s.equipment);
  const setSupportRating = useAerospaceStore((s) => s.setSupportRating);
  const limits = getFixedWingSupportLimits(tonnage);
  const identity = getFwsArmorIdentitySummary({
    armorType,
    usesBarArmor,
    barRating,
    barMaterialRating,
    armorTypeByArc,
  });
  const barOptions = getPreservedNumberOptions(
    limits.barRatings.map((value) => ({
      label: String(value),
      value,
    })),
    barRating,
  );
  const fields = [
    {
      label: 'BAR',
      field: 'barRating',
      value: barRating,
      options: barOptions,
      disabled: !identity.isBarArmor,
      note: identity.barNote,
    },
    {
      label: 'Structural Tech Rating',
      field: 'structuralTechRating',
      value: structuralTechRating,
      options: FWS_TECH_RATING_OPTIONS,
      disabled: false,
      note: undefined,
    },
    {
      label: 'Engine Tech Rating',
      field: 'engineTechRating',
      value: engineTechRating,
      options: FWS_TECH_RATING_OPTIONS,
      disabled: false,
      note: undefined,
    },
  ] as const;
  return (
    <fieldset
      disabled={readOnly}
      className="min-w-0"
      data-testid="fixed-wing-support-fields"
    >
      <legend className={cs.text.sectionTitle}>Fixed-Wing Support</legend>
      <FieldGrid>
        <FixedWingSupportTonnageField readOnly={readOnly} />
        {fields.map(({ label, field, value, options, disabled, note }) => (
          <Select
            key={field}
            variant="compact"
            label={label}
            description={note}
            value={value ?? ''}
            disabled={readOnly || disabled}
            onChange={(e) =>
              setSupportRating(
                field,
                e.target.value === '' ? undefined : Number(e.target.value),
              )
            }
            placeholder="Unknown"
          >
            <SelectOptions options={options} />
          </Select>
        ))}
        <DerivedValue
          label="Armor Tech Rating"
          note={<SetOnTab tab="Armor" />}
          data-testid="fixed-wing-armor-tech-rating"
        >
          {FWS_TECH_RATING_OPTIONS.find(
            ({ value }) => value === armorTechRating,
          )?.label ??
            armorTechRating ??
            'Unknown'}
        </DerivedValue>
        <DerivedValue label="Fire-Control Type">
          <span aria-label="Fire-Control Type">
            {getFixedWingSupportFireControl(
              equipment.map((m) => m.equipmentId),
            )}
          </span>
        </DerivedValue>
        <DerivedValue label="Available Item Slots">
          <span aria-label="Available Item Slots">{limits.itemSlots}</span>
        </DerivedValue>
      </FieldGrid>
    </fieldset>
  );
}
