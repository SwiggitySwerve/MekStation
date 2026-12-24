/**
 * Presentational sub-sections for AerospaceArmorTab.
 *
 * Extracted from AerospaceArmorTab.tsx to separate summary and arc-allocation
 * rendering from store bindings and keep each module focused and concise.
 */

import React, { type InputHTMLAttributes } from 'react';

import { Select } from '@/components/ui/Input';
import { ArmorTypeEnum } from '@/types/construction/ArmorType';
import { AerospaceLocation } from '@/types/construction/UnitLocation';
import { AerospaceSubType } from '@/types/unit/AerospaceInterfaces';
import { type IAerospaceArmorAllocation } from '@/unit-editor/aerospaceState';
import { maxArcArmorPointsForLocation } from '@/utils/construction/aerospace/armorArcCalculations';
import { formatTons } from '@/utils/formatting';

import type { FwsArmorTabViewModel } from './fwsArmorTabPresentation';

import {
  ArmorFigures,
  ArmorLocationRow,
  ArmorMassField,
  unallocatedTone,
  type ArmorFigure,
} from '../shared/ArmorParts';
import { customizerStyles as cs } from '../styles';
import { SelectOptions, type SelectOption } from '../tabs/SelectOptions';
import { AerospaceArmorDiagram } from './AerospaceArmorDiagram';
import { getAerospaceArmorArcs } from './aerospaceLocationLabels';

export interface AerospaceArmorConfigFieldsProps {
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
    <div className="mb-4 space-y-4">
      <Select
        variant="compact"
        label="Armor Type"
        description={fwsView?.identity.barNote}
        value={
          fwsView
            ? fwsView.identity.selectValue
            : (smallCraftArmorType ?? armorType)
        }
        onChange={onArmorTypeChange}
        disabled={readOnly}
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
      </Select>

      {/* Support Armor Tech Rating (A-F, independent; uniform BAR only per MVFArmorView.java:166-177,268-277) */}
      {fwsView && (
        <Select
          variant="compact"
          label="Armor Tech Rating"
          value={armorTechRating ?? ''}
          onChange={onArmorTechRatingChange}
          disabled={readOnly || !fwsView.canEditArmorTechRating}
          placeholder="Unknown"
          data-testid="aerospace-armor-tech-rating-select"
        >
          <SelectOptions options={fwsView.armorTechRatingOptions} />
        </Select>
      )}

      {/* Armor Tonnage / Small FWS Mass (kg) */}
      <ArmorMassField
        label={fwsView ? fwsView.massLabel : 'Armor Tonnage'}
        {...armorInput}
        max={tonnageInputMax}
        step={fwsView ? fwsView.inputStep : 0.5}
        disabled={readOnly || !canEditTonnage}
        aria-describedby={
          fwsView?.unavailableReason ? unavailableId : undefined
        }
        maxDisplay={
          fwsView ? fwsView.maxMassDisplay : formatTons(maxUsefulTonnage)
        }
        testIdPrefix="aerospace-armor"
      />
    </div>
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
  const figures: ArmorFigure[] = [
    {
      label: 'Available Points',
      value: hasPoints ? availablePoints : '—',
      testId: 'aerospace-armor-available',
    },
    {
      label: 'Allocated',
      value: allocatedPoints,
      tone: allocatedIsNegative ? 'error' : undefined,
      testId: 'aerospace-armor-allocated',
    },
    {
      label: 'Unallocated',
      value: hasPoints ? unallocatedPoints : '—',
      tone: unallocatedTone(unallocatedPoints, hasPoints),
      testId: 'aerospace-armor-unallocated',
    },
    {
      label: fwsView ? fwsView.rateLabel : 'Points/Ton',
      value: fwsView ? fwsView.rateDisplay : pointsPerTon,
      testId: 'aerospace-armor-points-per-ton',
    },
  ];
  if (fwsView) {
    figures.push(
      {
        label: 'Max Armor',
        value: fwsView.hasMaxPoints ? fwsView.maximumPoints : '—',
        testId: 'aerospace-armor-max-points',
      },
      {
        label: 'Bought',
        value: fwsView.hasRawPoints ? fwsView.rawPoints : '—',
        testId: 'aerospace-armor-bought',
      },
      {
        label: fwsView.installedMassLabel,
        value: fwsView.installedMassDisplay,
        testId: 'aerospace-armor-installed-mass',
      },
    );
  }

  return (
    <ArmorFigures figures={figures} data-testid="aerospace-armor-summary">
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
    </ArmorFigures>
  );
}

export interface AerospaceArcAllocationSectionProps {
  readonly subType: AerospaceSubType;
  readonly tonnage: number;
  readonly armorAllocation: IAerospaceArmorAllocation;
  readonly readOnly: boolean;
  readonly onArcArmorChange: (arc: AerospaceLocation, points: number) => void;
}

export function AerospaceArcAllocationSection({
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
        {getAerospaceArmorArcs(subType).map(({ arc, label }) => (
          <ArmorLocationRow
            key={arc}
            label={label}
            value={armorAllocation[arc] ?? 0}
            max={maxArcArmorPointsForLocation(arc, tonnage, subType)}
            readOnly={readOnly}
            onChange={(points) => onArcArmorChange(arc, points || 0)}
            testIds={{
              row: `aerospace-arc-row-${arc}`,
              slider: `aerospace-arc-slider-${arc}`,
              input: `aerospace-arc-input-${arc}`,
            }}
          />
        ))}
      </div>

      {/* Aerospace Armor Diagram */}
      <div className="mt-6">
        <AerospaceArmorDiagram />
      </div>
    </section>
  );
}
