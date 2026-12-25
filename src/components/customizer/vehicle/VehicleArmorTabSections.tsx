/**
 * Presentational configuration and summary sub-sections for `VehicleArmorTab`,
 * separated from store subscriptions so each module stays focused and concise.
 */
import React, { type InputHTMLAttributes } from 'react';

import { Select } from '@/components/ui/Input';
import { ArmorTypeEnum } from '@/types/construction/ArmorType';
import { plural } from '@/utils/formatting/plural';

import type {
  VehicleArmorEditorFigures,
  VehicleArmorTabViewModel,
} from './vehicleSupportArmorPresentation';

import {
  ArmorFigures,
  ArmorMassField,
  unallocatedTone,
} from '../shared/ArmorParts';
import { customizerStyles as cs } from '../styles';
import { SelectOptions } from '../tabs/SelectOptions';
import { ARMOR_TYPE_OPTIONS } from './VehicleArmorTab.constants';
import { vehicleArmorExcessHeading } from './vehicleCheckFeedback';

export interface VehicleArmorConfigFieldsProps {
  readonly barNoteId: string;
  readonly unavailableId: string;
  readonly readOnly: boolean;
  readonly armorType: ArmorTypeEnum;
  readonly view: VehicleArmorTabViewModel;
  readonly armorInput: Pick<
    InputHTMLAttributes<HTMLInputElement>,
    'value' | 'onFocus' | 'onBlur' | 'onChange'
  >;
  readonly onArmorTypeChange: (e: React.ChangeEvent<HTMLSelectElement>) => void;
  readonly onBarMaterialChange: (
    e: React.ChangeEvent<HTMLSelectElement>,
  ) => void;
  readonly onBarRatingChange: (e: React.ChangeEvent<HTMLSelectElement>) => void;
}

export function VehicleArmorConfigFields({
  barNoteId,
  unavailableId,
  readOnly,
  armorType,
  view,
  armorInput,
  onArmorTypeChange,
  onBarMaterialChange,
  onBarRatingChange,
}: VehicleArmorConfigFieldsProps): React.ReactElement {
  return (
    <div className="mb-4 space-y-4">
      <div>
        <Select
          variant="compact"
          label="Armor Type"
          value={view.isUniformBar ? 'BAR' : armorType}
          onChange={onArmorTypeChange}
          disabled={readOnly}
          aria-describedby={view.identityNote ? barNoteId : undefined}
          data-testid="vehicle-armor-type-select"
        >
          {view.isUniformBar && <option value="BAR">{view.barLabel}</option>}
          {!view.isUniformBar && !view.hasListedArmorOption && (
            <option value={armorType}>{armorType}</option>
          )}
          <SelectOptions options={ARMOR_TYPE_OPTIONS} />
        </Select>
        {view.identityNote && (
          <p id={barNoteId} className={`${cs.text.secondary} mt-1`}>
            {view.identityNote}
          </p>
        )}
      </div>

      {/* Ground Support BAR Material & Protection Rating Controls */}
      {view.isSupport && (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Select
            variant="compact"
            label="BAR Material"
            value={view.barMaterialSelectValue}
            onChange={onBarMaterialChange}
            disabled={readOnly}
            aria-describedby={view.identityNote ? barNoteId : undefined}
            data-testid="vehicle-bar-material-select"
          >
            <SelectOptions options={view.barMaterialOptions} />
          </Select>
          <Select
            variant="compact"
            label="BAR Protection Rating"
            value={view.barRatingSelectValue}
            onChange={onBarRatingChange}
            disabled={readOnly}
            data-testid="vehicle-bar-rating-select"
          >
            <SelectOptions options={view.barRatingOptions} />
          </Select>
        </div>
      )}

      {/* Armor Tonnage / Small Support Mass (kg) */}
      <ArmorMassField
        label={view.massLabel}
        testIdPrefix="vehicle-armor"
        maxDisplay={view.maxMassDisplay}
        {...armorInput}
        max={view.inputMax}
        step={view.inputStep}
        disabled={readOnly || !view.canEditTonnage}
        aria-describedby={view.unavailableReason ? unavailableId : undefined}
      />
    </div>
  );
}

export interface VehicleArmorSummaryProps {
  readonly view: VehicleArmorTabViewModel;
  readonly figures: VehicleArmorEditorFigures;
  readonly unavailableId: string;
}

export function VehicleArmorSummary({
  view,
  figures,
  unavailableId,
}: VehicleArmorSummaryProps): React.ReactElement {
  const {
    availablePoints,
    allocatedPoints,
    maxTotalArmor,
    unallocatedPoints,
    wastedPoints,
    overLimitPoints,
  } = figures;
  const allocatedIsNegative =
    (view.hasPoints && allocatedPoints > availablePoints) ||
    (view.hasMaxArmor && overLimitPoints > 0);

  return (
    <ArmorFigures
      data-testid="vehicle-armor-summary"
      figures={[
        {
          label: 'Available Points',
          value: view.hasPoints ? availablePoints : '—',
        },
        {
          label: 'Allocated',
          value: allocatedPoints,
          tone: allocatedIsNegative ? 'error' : undefined,
        },
        {
          label: 'Unallocated',
          value: view.hasPoints ? unallocatedPoints : '—',
          tone: unallocatedTone(unallocatedPoints, view.hasPoints),
        },
        { label: 'Max Armor', value: view.hasMaxArmor ? maxTotalArmor : '—' },
        ...(view.isSmallSupport
          ? [
              {
                label: 'kg/Point',
                value: view.kgPerPoint ?? '—',
                testId: 'vehicle-armor-kg-per-point',
              },
            ]
          : []),
      ]}
    >
      {view.hasMaxArmor && overLimitPoints > 0 && (
        <p className={`${cs.text.valueNegative} mt-2 text-xs`} role="status">
          {vehicleArmorExcessHeading(overLimitPoints)}
        </p>
      )}
      {view.hasPoints && wastedPoints > 0 && (
        <p className="mt-2 text-xs text-amber-400">
          {plural(wastedPoints, 'point')} wasted (exceeds maximum)
        </p>
      )}
      {view.unavailableReason && (
        <p
          id={unavailableId}
          role="status"
          aria-live="polite"
          className={`${cs.text.valueWarning} mt-2 text-xs`}
          data-testid="vehicle-armor-unavailable"
        >
          {view.unavailableReason}
        </p>
      )}
    </ArmorFigures>
  );
}
