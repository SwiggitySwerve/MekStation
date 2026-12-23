/**
 * Presentational sub-sections for AerospaceArmorTab.
 *
 * Extracted from AerospaceArmorTab.tsx to separate summary and arc-allocation
 * rendering from store bindings and keep each module focused and concise.
 */

import React, { type InputHTMLAttributes } from 'react';

import { ArmorTypeEnum } from '@/types/construction/ArmorType';
import { AerospaceLocation } from '@/types/construction/UnitLocation';
import { AerospaceSubType } from '@/types/unit/AerospaceInterfaces';
import { type IAerospaceArmorAllocation } from '@/unit-editor/aerospaceState';
import { maxArcArmorPointsForLocation } from '@/utils/construction/aerospace/armorArcCalculations';
import { formatTons } from '@/utils/formatting';

import type { FwsArmorTabViewModel } from './fwsArmorTabPresentation';

import { customizerStyles as cs } from '../styles';
import { SelectOptions, type SelectOption } from '../tabs/SelectOptions';
import { AerospaceArmorDiagram } from './AerospaceArmorDiagram';
import { getAerospaceArmorArcs } from './aerospaceLocationLabels';

export interface AerospaceArmorConfigFieldsProps {
  readonly armorTypeId: string;
  readonly armorTechRatingId: string;
  readonly armorTonnageId: string;
  readonly barNoteId: string;
  readonly unavailableId: string;
  readonly readOnly: boolean;
  readonly armorType: ArmorTypeEnum;
  readonly smallCraftArmorType?: string;
  readonly armorTechRating?: number;
  readonly defaultArmorTypeOptions: readonly SelectOption<ArmorTypeEnum>[];
  readonly fwsView?: FwsArmorTabViewModel;
  readonly armorInput: Pick<
    InputHTMLAttributes<HTMLInputElement>,
    'value' | 'onFocus' | 'onBlur' | 'onChange'
  >;
  readonly tonnageInputMax: number | undefined;
  readonly maxUsefulTonnage: number;
  readonly canEditTonnage: boolean;
  readonly onArmorTypeChange: (e: React.ChangeEvent<HTMLSelectElement>) => void;
  readonly onArmorTechRatingChange: (
    e: React.ChangeEvent<HTMLSelectElement>,
  ) => void;
}

export function AerospaceArmorConfigFields({
  armorTypeId,
  armorTechRatingId,
  armorTonnageId,
  barNoteId,
  unavailableId,
  readOnly,
  armorType,
  smallCraftArmorType,
  armorTechRating,
  defaultArmorTypeOptions,
  fwsView,
  armorInput,
  tonnageInputMax,
  maxUsefulTonnage,
  canEditTonnage,
  onArmorTypeChange,
  onArmorTechRatingChange,
}: AerospaceArmorConfigFieldsProps): React.ReactElement {
  return (
    <>
      {/* Armor Type */}
      <div className="mb-4">
        <label htmlFor={armorTypeId} className={cs.text.label}>
          Armor Type
        </label>
        <select
          id={armorTypeId}
          value={
            fwsView
              ? fwsView.identity.selectValue
              : (smallCraftArmorType ?? armorType)
          }
          onChange={onArmorTypeChange}
          disabled={readOnly}
          aria-describedby={fwsView?.identity.barNote ? barNoteId : undefined}
          className={`${cs.select.full} mt-1`}
          data-testid="aerospace-armor-type-select"
        >
          {fwsView ? (
            <SelectOptions options={fwsView.identity.selectOptions} />
          ) : (
            <>
              {smallCraftArmorType && (
                <option value={smallCraftArmorType}>
                  {smallCraftArmorType
                    .toLowerCase()
                    .replaceAll('_', ' ')
                    .replace(/\b\w/g, (letter) => letter.toUpperCase())}
                </option>
              )}
              <SelectOptions options={defaultArmorTypeOptions} />
            </>
          )}
        </select>
        {fwsView?.identity.barNote && (
          <p id={barNoteId} className={`${cs.text.secondary} mt-1`}>
            {fwsView.identity.barNote}
          </p>
        )}
      </div>

      {/* Support Armor Tech Rating (A-F, independent; uniform BAR only per MVFArmorView.java:166-177,268-277) */}
      {fwsView && (
        <div className="mb-4">
          <label htmlFor={armorTechRatingId} className={cs.text.label}>
            Armor Tech Rating
          </label>
          <select
            id={armorTechRatingId}
            value={armorTechRating ?? ''}
            onChange={onArmorTechRatingChange}
            disabled={readOnly || !fwsView.canEditArmorTechRating}
            className={`${cs.select.full} mt-1`}
            data-testid="aerospace-armor-tech-rating-select"
          >
            <option value="">Unknown</option>
            <SelectOptions options={fwsView.armorTechRatingOptions} />
          </select>
        </div>
      )}

      {/* Armor Tonnage / Small FWS Mass (kg) */}
      <div className="mb-4">
        <label htmlFor={armorTonnageId} className={cs.text.label}>
          {fwsView ? fwsView.massLabel : 'Armor Tonnage'}
        </label>
        <div className="mt-1 flex items-center gap-2">
          <input
            id={armorTonnageId}
            type="number"
            {...armorInput}
            min={0}
            max={tonnageInputMax}
            step={fwsView ? fwsView.inputStep : 0.5}
            disabled={readOnly || !canEditTonnage}
            aria-describedby={
              fwsView?.unavailableReason ? unavailableId : undefined
            }
            className={`${cs.input.number} w-20`}
            data-testid="aerospace-armor-tonnage-input"
          />
          <span
            className={cs.text.secondary}
            data-testid="aerospace-armor-max-tonnage"
          >
            / {fwsView ? fwsView.maxMassDisplay : formatTons(maxUsefulTonnage)}{' '}
            max
          </span>
        </div>
      </div>
    </>
  );
}

export interface AerospaceArmorSummaryProps {
  readonly fwsView?: FwsArmorTabViewModel;
  readonly hasPoints: boolean;
  readonly availablePoints: number;
  readonly allocatedPoints: number;
  readonly unallocatedPoints: number;
  readonly pointsPerTon: number;
  readonly allocatedIsNegative: boolean;
  readonly unavailableId: string;
}

export function AerospaceArmorSummary({
  fwsView,
  hasPoints,
  availablePoints,
  allocatedPoints,
  unallocatedPoints,
  pointsPerTon,
  allocatedIsNegative,
  unavailableId,
}: AerospaceArmorSummaryProps): React.ReactElement {
  return (
    <div
      className={`${cs.panel.summary} mb-4`}
      data-testid="aerospace-armor-summary"
    >
      <div className="grid grid-cols-2 gap-2 text-sm">
        <div>
          <span className={cs.text.label}>Available Points:</span>
          <span
            className={`${cs.text.value} ml-2`}
            data-testid="aerospace-armor-available"
          >
            {hasPoints ? availablePoints : '—'}
          </span>
        </div>
        <div>
          <span className={cs.text.label}>Allocated:</span>
          <span
            className={`ml-2 ${
              allocatedIsNegative ? cs.text.valueNegative : cs.text.value
            }`}
            data-testid="aerospace-armor-allocated"
          >
            {allocatedPoints}
          </span>
        </div>
        <div>
          <span className={cs.text.label}>Unallocated:</span>
          <span
            className={`ml-2 ${
              hasPoints && unallocatedPoints < 0
                ? cs.text.valueNegative
                : hasPoints && unallocatedPoints > 0
                  ? cs.text.valueWarning
                  : cs.text.value
            }`}
            data-testid="aerospace-armor-unallocated"
          >
            {hasPoints ? unallocatedPoints : '—'}
          </span>
        </div>
        <div>
          <span className={cs.text.label}>
            {fwsView ? fwsView.rateLabel : 'Points/Ton:'}
          </span>
          <span
            className={`${cs.text.value} ml-2`}
            data-testid="aerospace-armor-points-per-ton"
          >
            {fwsView ? fwsView.rateDisplay : pointsPerTon}
          </span>
        </div>
        {fwsView && (
          <>
            <div>
              <span className={cs.text.label}>Max Armor:</span>
              <span
                className={`${cs.text.value} ml-2`}
                data-testid="aerospace-armor-max-points"
              >
                {fwsView.hasMaxPoints ? fwsView.maximumPoints : '—'}
              </span>
            </div>
            <div>
              <span className={cs.text.label}>Bought:</span>
              <span
                className={`${cs.text.value} ml-2`}
                data-testid="aerospace-armor-bought"
              >
                {fwsView.hasRawPoints ? fwsView.rawPoints : '—'}
              </span>
            </div>
            <div className="col-span-2">
              <span className={cs.text.label}>
                {fwsView.installedMassLabel}
              </span>
              <span
                className={`${cs.text.value} ml-2`}
                data-testid="aerospace-armor-installed-mass"
              >
                {fwsView.installedMassDisplay}
              </span>
            </div>
          </>
        )}
      </div>
      {fwsView && fwsView.overLimitPoints > 0 && (
        <p
          className={`${cs.text.valueNegative} mt-2 text-xs`}
          role="status"
          data-testid="aerospace-armor-over-limit"
        >
          Allocated armor exceeds the {fwsView.maximumPoints}-point maximum by{' '}
          {fwsView.overLimitPoints}.
        </p>
      )}
      {fwsView && fwsView.wastedPoints > 0 && (
        <p
          className="mt-2 text-xs text-amber-400"
          data-testid="aerospace-armor-wasted"
        >
          {fwsView.wastedPoints}{' '}
          {fwsView.wastedPoints === 1 ? 'point' : 'points'} wasted (exceeds{' '}
          {fwsView.maximumPoints}-point maximum)
        </p>
      )}
      {fwsView?.unavailableReason && (
        <p
          id={unavailableId}
          role="status"
          aria-live="polite"
          className={`${cs.text.valueWarning} mt-2 text-xs`}
          data-testid="aerospace-armor-unavailable"
        >
          {fwsView.unavailableReason}
        </p>
      )}
    </div>
  );
}

export interface AerospaceArcAllocationSectionProps {
  readonly idPrefix: string;
  readonly subType: AerospaceSubType;
  readonly tonnage: number;
  readonly armorAllocation: IAerospaceArmorAllocation;
  readonly readOnly: boolean;
  readonly onArcArmorChange: (arc: AerospaceLocation, points: number) => void;
}

export function AerospaceArcAllocationSection({
  idPrefix,
  subType,
  tonnage,
  armorAllocation,
  readOnly,
  onArcArmorChange,
}: AerospaceArcAllocationSectionProps): React.ReactElement {
  return (
    <section data-testid="aerospace-arc-allocation-section">
      <h3 className={cs.text.sectionTitle}>Arc Allocation</h3>

      <div className="space-y-3">
        {getAerospaceArmorArcs(subType).map(({ arc, label }) => {
          const currentValue = armorAllocation[arc] ?? 0;
          const maxValue = maxArcArmorPointsForLocation(arc, tonnage, subType);
          const arcInputId = `${idPrefix}-arc-${arc}`;

          return (
            <div
              key={arc}
              className="flex items-center gap-3"
              data-testid={`aerospace-arc-row-${arc}`}
            >
              <label htmlFor={arcInputId} className={`${cs.text.label} w-24`}>
                {label}
              </label>
              {maxValue !== null && (
                <input
                  aria-label={`${label} armor slider`}
                  type="range"
                  value={currentValue}
                  onChange={(e) =>
                    onArcArmorChange(arc, Number(e.target.value))
                  }
                  min={0}
                  max={maxValue}
                  disabled={readOnly || maxValue === 0}
                  className="flex-1"
                  data-testid={`aerospace-arc-slider-${arc}`}
                />
              )}
              <div className="flex w-20 items-center gap-1">
                <input
                  id={arcInputId}
                  type="number"
                  value={currentValue}
                  onChange={(e) =>
                    onArcArmorChange(arc, Number(e.target.value))
                  }
                  min={0}
                  max={maxValue ?? undefined}
                  disabled={readOnly || maxValue === 0}
                  className={`${cs.input.number} ${maxValue === null ? 'w-20' : 'w-12'}`}
                  data-testid={`aerospace-arc-input-${arc}`}
                />
                {maxValue !== null && (
                  <span className={cs.text.secondary}>/{maxValue}</span>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Aerospace Armor Diagram */}
      <div className="mt-6">
        <AerospaceArmorDiagram />
      </div>
    </section>
  );
}
