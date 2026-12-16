import React, { useId } from 'react';

import { useAerospaceStore } from '@/stores/useAerospaceStore';
import {
  getFixedWingSupportLimits,
  getFixedWingSupportFireControl,
} from '@/utils/construction/aerospace/fixedWingSupport';
import { formatTons } from '@/utils/formatting';
import { formatTonnage } from '@/utils/physical/tonnage';

import { useDesignTonnageInput } from '../shared/useDesignTonnageInput';
import { customizerStyles as cs } from '../styles';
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
    <>
      <label className={`${cs.text.label} block`}>
        Fixed-Wing Support Tonnage
        <input
          type="number"
          disabled={readOnly}
          min={limits.minTonnageExclusive}
          max={limits.maxTonnage}
          step="any"
          {...input}
          className={`${cs.input.full} mt-1 min-h-11`}
        />
      </label>
      <p className="text-text-theme-secondary text-xs">
        Greater than {formatTonnage(limits.minTonnageExclusive)} to{' '}
        {formatTons(limits.maxTonnage, 0)}; large above{' '}
        {formatTons(limits.largeThreshold, 0)}.
      </p>
    </>
  );
}

/** Fixed-wing support source facts, inside the existing chassis section. */
export function FixedWingSupportFields({
  readOnly,
}: {
  readOnly: boolean;
}): React.ReactElement {
  const idPrefix = useId();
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
  const armorTechOptions = getPreservedNumberOptions(
    FWS_TECH_RATING_OPTIONS,
    armorTechRating,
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
    {
      label: 'Armor Tech Rating',
      field: 'armorTechRating',
      value: armorTechRating,
      options: armorTechOptions,
      disabled: !identity.isBarArmor,
      note: identity.isBarArmor
        ? undefined
        : 'Applies to uniform BAR armor only.',
    },
  ] as const;
  return (
    <fieldset
      disabled={readOnly}
      className="mb-4 min-w-0 space-y-3"
      data-testid="fixed-wing-support-fields"
    >
      <legend className={cs.text.sectionTitle}>Fixed-Wing Support</legend>
      <FixedWingSupportTonnageField readOnly={readOnly} />
      {fields.map(({ label, field, value, options, disabled, note }) => {
        const noteId = note ? `${idPrefix}-${field}-note` : undefined;
        return (
          <div key={field} className="space-y-1">
            <label className={`${cs.text.label} block`}>
              {label}
              <select
                value={value ?? ''}
                disabled={readOnly || disabled}
                aria-describedby={noteId}
                onChange={(e) =>
                  setSupportRating(
                    field,
                    e.target.value === '' ? undefined : Number(e.target.value),
                  )
                }
                className={`${cs.select.full} mt-1 min-h-11`}
              >
                <option value="">Unknown</option>
                {options.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </label>
            {note && (
              <p id={noteId} className="text-text-theme-secondary text-xs">
                {note}
              </p>
            )}
          </div>
        );
      })}
      <dl className="grid min-w-0 grid-cols-1 gap-2 sm:grid-cols-2">
        <div>
          <dt className={cs.text.label}>Fire-Control Type</dt>
          <dd aria-label="Fire-Control Type" className={cs.text.value}>
            {getFixedWingSupportFireControl(
              equipment.map((m) => m.equipmentId),
            )}
          </dd>
        </div>
        <div>
          <dt className={cs.text.label}>Available Item Slots</dt>
          <dd aria-label="Available Item Slots" className={cs.text.value}>
            {limits.itemSlots}
          </dd>
        </div>
      </dl>
    </fieldset>
  );
}
