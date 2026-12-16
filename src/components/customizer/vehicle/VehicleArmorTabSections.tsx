/**
 * Presentational configuration and summary sub-sections for `VehicleArmorTab`,
 * separated from store subscriptions so each module stays focused and concise.
 */
import React, { type InputHTMLAttributes } from 'react';

import { ArmorTypeEnum } from '@/types/construction/ArmorType';

import type {
  VehicleArmorEditorFigures,
  VehicleArmorTabViewModel,
} from './vehicleSupportArmorPresentation';

import { customizerStyles as cs } from '../styles';
import { SelectOptions } from '../tabs/SelectOptions';
import { ARMOR_TYPE_OPTIONS } from './VehicleArmorTab.constants';
import { vehicleArmorExcessHeading } from './vehicleCheckFeedback';

export interface VehicleArmorConfigFieldsProps {
  readonly armorTypeId: string;
  readonly barMaterialId: string;
  readonly barRatingId: string;
  readonly armorTonnageId: string;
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
  armorTypeId,
  barMaterialId,
  barRatingId,
  armorTonnageId,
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
    <>
      {/* Armor Type */}
      <div className="mb-4">
        <label htmlFor={armorTypeId} className={cs.text.label}>
          Armor Type
        </label>
        <select
          id={armorTypeId}
          value={view.isUniformBar ? 'BAR' : armorType}
          onChange={onArmorTypeChange}
          disabled={readOnly}
          aria-describedby={view.identityNote ? barNoteId : undefined}
          className={`${cs.select.full} mt-1`}
          data-testid="vehicle-armor-type-select"
        >
          {view.isUniformBar && <option value="BAR">{view.barLabel}</option>}
          {!view.isUniformBar && !view.hasListedArmorOption && (
            <option value={armorType}>{armorType}</option>
          )}
          <SelectOptions options={ARMOR_TYPE_OPTIONS} />
        </select>
        {view.identityNote && (
          <p id={barNoteId} className={`${cs.text.secondary} mt-1`}>
            {view.identityNote}
          </p>
        )}
      </div>

      {/* Ground Support BAR Material & Protection Rating Controls */}
      {view.isSupport && (
        <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor={barMaterialId} className={cs.text.label}>
              BAR Material
            </label>
            <select
              id={barMaterialId}
              value={view.barMaterialSelectValue}
              onChange={onBarMaterialChange}
              disabled={readOnly}
              aria-describedby={view.identityNote ? barNoteId : undefined}
              className={`${cs.select.full} mt-1`}
              data-testid="vehicle-bar-material-select"
            >
              <SelectOptions options={view.barMaterialOptions} />
            </select>
          </div>
          <div>
            <label htmlFor={barRatingId} className={cs.text.label}>
              BAR Protection Rating
            </label>
            <select
              id={barRatingId}
              value={view.barRatingSelectValue}
              onChange={onBarRatingChange}
              disabled={readOnly}
              className={`${cs.select.full} mt-1`}
              data-testid="vehicle-bar-rating-select"
            >
              <SelectOptions options={view.barRatingOptions} />
            </select>
          </div>
        </div>
      )}

      {/* Armor Tonnage / Small Support Mass (kg) */}
      <div className="mb-4">
        <label htmlFor={armorTonnageId} className={cs.text.label}>
          {view.massLabel}
        </label>
        <div className="mt-1 flex items-center gap-2">
          <input
            id={armorTonnageId}
            type="number"
            {...armorInput}
            min={0}
            max={view.inputMax}
            step={view.inputStep}
            disabled={readOnly || !view.canEditTonnage}
            aria-describedby={
              view.unavailableReason ? unavailableId : undefined
            }
            className={`${cs.input.number} w-20`}
            data-testid="vehicle-armor-tonnage-input"
          />
          <span
            className={cs.text.secondary}
            data-testid="vehicle-armor-max-tonnage"
          >
            / {view.maxMassDisplay} max
          </span>
        </div>
      </div>
    </>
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
    <div
      className={`${cs.panel.summary} mb-4`}
      data-testid="vehicle-armor-summary"
    >
      <div className="grid grid-cols-2 gap-2 text-sm">
        <div>
          <span className={cs.text.label}>Available Points:</span>
          <span className={`${cs.text.value} ml-2`}>
            {view.hasPoints ? availablePoints : '—'}
          </span>
        </div>
        <div>
          <span className={cs.text.label}>Allocated:</span>
          <span
            className={`ml-2 ${
              allocatedIsNegative ? cs.text.valueNegative : cs.text.value
            }`}
          >
            {allocatedPoints}
          </span>
        </div>
        <div>
          <span className={cs.text.label}>Unallocated:</span>
          <span
            className={`ml-2 ${
              view.hasPoints && unallocatedPoints < 0
                ? cs.text.valueNegative
                : view.hasPoints && unallocatedPoints > 0
                  ? cs.text.valueWarning
                  : cs.text.value
            }`}
          >
            {view.hasPoints ? unallocatedPoints : '—'}
          </span>
        </div>
        <div>
          <span className={cs.text.label}>Max Armor:</span>
          <span className={`${cs.text.value} ml-2`}>
            {view.hasMaxArmor ? maxTotalArmor : '—'}
          </span>
        </div>
        {view.isSmallSupport && (
          <div>
            <span className={cs.text.label}>kg/Point:</span>
            <span
              className={`${cs.text.value} ml-2`}
              data-testid="vehicle-armor-kg-per-point"
            >
              {view.kgPerPoint ?? '—'}
            </span>
          </div>
        )}
      </div>
      {view.hasMaxArmor && overLimitPoints > 0 && (
        <p className={`${cs.text.valueNegative} mt-2 text-xs`} role="status">
          {vehicleArmorExcessHeading(overLimitPoints)}
        </p>
      )}
      {view.hasPoints && wastedPoints > 0 && (
        <p className="mt-2 text-xs text-amber-400">
          {wastedPoints} points wasted (exceeds maximum)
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
    </div>
  );
}
