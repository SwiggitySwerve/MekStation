import React from 'react';

import { Select } from '@/components/ui/Input';
import { Notice } from '@/components/ui/Notice';
import { Stepper } from '@/components/ui/Stepper';
import { BATTLEMECH_TONNAGE } from '@/services/construction/constructionConstants';
import { useUnitStore } from '@/stores/useUnitStore';
import { formatTons } from '@/utils/formatting';
import { structureSlotCount } from '@/utils/validation/mechFrameProjection';

import type {
  StructureConfigurationOption,
  StructureTabCalculations,
  StructureTabFilteredOptions,
} from './StructureTabViewTypes';

import { customizerStyles as cs } from '../styles';
import {
  STRUCTURE_CONTROL_WIDTH,
  STRUCTURE_HELP,
  STRUCTURE_LABEL_CELL,
  STRUCTURE_META_END,
  STRUCTURE_ROW_GRID,
  STRUCTURE_ROW_LABEL,
} from './StructureTabRowLayout';

/** "19.0 t · 6 slots": a component's weight and critical-slot cost. */
function formatCostMeta(weight: number, slots: number): string {
  return `${formatTons(weight)} · ${slots} ${slots === 1 ? 'slot' : 'slots'}`;
}

export interface StructureOption {
  readonly type: string;
  readonly name: string;
}

export interface ChassisSelectHandlers {
  readonly handleEngineTypeChange: (
    e: React.ChangeEvent<HTMLSelectElement>,
  ) => void;
  readonly handleGyroTypeChange: (
    e: React.ChangeEvent<HTMLSelectElement>,
  ) => void;
  readonly handleStructureTypeChange: (
    e: React.ChangeEvent<HTMLSelectElement>,
  ) => void;
  readonly handleCockpitTypeChange: (
    e: React.ChangeEvent<HTMLSelectElement>,
  ) => void;
}

export function TonnageControl({
  readOnly,
  tonnage,
  isSuperheavy,
  onChange,
}: {
  readonly readOnly: boolean;
  readonly tonnage: number;
  readonly isSuperheavy: boolean;
  readonly onChange: (newTonnage: number) => void;
}): React.ReactElement {
  return (
    <div className={STRUCTURE_ROW_GRID}>
      <label className={STRUCTURE_ROW_LABEL} htmlFor="tonnage">
        Tonnage
      </label>
      <Stepper
        id="tonnage"
        label="Tonnage"
        noun="tonnage"
        value={tonnage}
        min={BATTLEMECH_TONNAGE.min}
        max={BATTLEMECH_TONNAGE.max}
        step={BATTLEMECH_TONNAGE.step}
        disabled={readOnly}
        describedBy="tonnage-help"
        className={STRUCTURE_CONTROL_WIDTH}
        onChange={onChange}
        onInput={(raw) => onChange(parseInt(raw, 10) || BATTLEMECH_TONNAGE.min)}
      />
      <p id="tonnage-help" className={`${STRUCTURE_HELP} m-0`}>
        Range {BATTLEMECH_TONNAGE.min}&ndash;
        {formatTons(BATTLEMECH_TONNAGE.max, 0)}.
      </p>
      {isSuperheavy && (
        <Notice tone="warning" className="col-span-full">
          <p className="text-xs">
            Superheavy: double-slot crits, SUPERHEAVY cockpit/gyro required
          </p>
        </Notice>
      )}
    </div>
  );
}
/**
 * Motive Type (biped, quad, ...) is chassis configuration, so it sits with
 * Tonnage in the Chassis card. Its warning stays attached to the control.
 */
export function MotiveTypeControl({
  readOnly,
  configuration,
  options,
  onChange,
}: {
  readonly readOnly: boolean;
  readonly configuration: string;
  readonly options: readonly StructureConfigurationOption[];
  readonly onChange: (e: React.ChangeEvent<HTMLSelectElement>) => void;
}): React.ReactElement {
  return (
    <div className={STRUCTURE_ROW_GRID}>
      <label className={STRUCTURE_ROW_LABEL} htmlFor="motive-type">
        Motive Type
      </label>
      <Select
        variant="compact"
        id="motive-type"
        className={STRUCTURE_CONTROL_WIDTH}
        disabled={readOnly}
        aria-describedby="configuration-change-help"
        value={configuration}
        onChange={onChange}
        options={options}
      />
      <p id="configuration-change-help" className={`${STRUCTURE_HELP} m-0`}>
        Changing configuration clears armor in removed locations and returns
        their equipment to unassigned.
      </p>
    </div>
  );
}

export function SystemSelects({
  readOnly,
  calculations,
  filteredOptions,
  engineType,
  gyroType,
  internalStructureType,
  cockpitType,
  isFrankenMek,
  handleEngineTypeChange,
  handleGyroTypeChange,
  handleStructureTypeChange,
  handleCockpitTypeChange,
}: {
  readonly readOnly: boolean;
  readonly calculations: StructureTabCalculations;
  readonly filteredOptions: StructureTabFilteredOptions;
  readonly engineType: string;
  readonly gyroType: string;
  readonly internalStructureType: string;
  readonly cockpitType: string;
  readonly isFrankenMek: boolean;
} & ChassisSelectHandlers): React.ReactElement {
  return (
    <div className="space-y-4">
      <section aria-labelledby="drive-system-heading">
        <h4 id="drive-system-heading" className={`${cs.text.subsection} mb-2`}>
          Drive System
        </h4>
        <LabeledSelect
          label="Engine"
          meta={formatCostMeta(
            calculations.engineWeight,
            calculations.engineSlots,
          )}
          disabled={readOnly}
          value={engineType}
          options={filteredOptions.engines}
          onChange={handleEngineTypeChange}
        />
      </section>

      <section aria-labelledby="chassis-systems-heading">
        <h4
          id="chassis-systems-heading"
          className={`${cs.text.subsection} mb-2`}
        >
          Chassis Systems
        </h4>
        <div className="space-y-2">
          <LabeledSelect
            label="Gyro"
            meta={formatCostMeta(
              calculations.gyroWeight,
              calculations.gyroSlots,
            )}
            disabled={readOnly}
            value={gyroType}
            options={filteredOptions.gyros}
            onChange={handleGyroTypeChange}
          />
          {isFrankenMek ? (
            <FrankenStructureRow weight={calculations.structureWeight} />
          ) : (
            <LabeledSelect
              label="Structure"
              meta={formatCostMeta(
                calculations.structureWeight,
                calculations.structureSlots,
              )}
              disabled={readOnly}
              value={internalStructureType}
              options={filteredOptions.structures}
              onChange={handleStructureTypeChange}
            />
          )}
          <LabeledSelect
            label="Cockpit"
            meta={formatCostMeta(
              calculations.cockpitWeight,
              calculations.cockpitSlots,
            )}
            disabled={readOnly}
            value={cockpitType}
            options={filteredOptions.cockpits}
            onChange={handleCockpitTypeChange}
          />
        </div>
      </section>
    </div>
  );
}

/** A FrankenMek has no one structure type: the row keeps the cost alone. */
function FrankenStructureRow({
  weight,
}: {
  readonly weight: number;
}): React.ReactElement {
  const slots = useUnitStore(structureSlotCount);
  return (
    <div className={STRUCTURE_ROW_GRID}>
      <span className={STRUCTURE_ROW_LABEL}>Structure</span>
      <p className={`${cs.text.secondary} m-0`}>Set for each location above.</p>
      <span className={STRUCTURE_META_END}>
        {formatCostMeta(weight, slots)}
      </span>
    </div>
  );
}

function LabeledSelect({
  label,
  meta,
  disabled,
  value,
  options,
  onChange,
}: {
  readonly label: string;
  readonly meta: string;
  readonly disabled: boolean;
  readonly value: string;
  readonly options: readonly StructureOption[];
  readonly onChange: (e: React.ChangeEvent<HTMLSelectElement>) => void;
}): React.ReactElement {
  const id = `${label.toLowerCase()}-select`;

  return (
    <div className={STRUCTURE_ROW_GRID}>
      <label className={STRUCTURE_ROW_LABEL} htmlFor={id}>
        {label}
      </label>
      <Select
        variant="compact"
        id={id}
        className={STRUCTURE_CONTROL_WIDTH}
        disabled={disabled}
        value={value}
        onChange={onChange}
        options={options.map(({ type, name }) => ({
          value: type,
          label: name,
        }))}
      />
      <span className={STRUCTURE_META_END}>{meta}</span>
    </div>
  );
}

export function EngineRatingSummary({
  engineRating,
  isAtMaxEngineRating,
  walkMP,
  tonnage,
}: {
  readonly engineRating: number;
  readonly isAtMaxEngineRating: boolean;
  readonly walkMP: number;
  readonly tonnage: number;
}): React.ReactElement {
  return (
    <div
      className={`${STRUCTURE_ROW_GRID} border-border-theme-subtle border-t pt-3`}
    >
      <span className={`text-sm ${cs.text.label} ${STRUCTURE_LABEL_CELL}`}>
        Engine Rating
      </span>
      <span
        className={`text-sm tabular-nums ${isAtMaxEngineRating ? 'text-accent font-bold' : cs.text.value}`}
      >
        {engineRating}
      </span>
      <span className={STRUCTURE_META_END}>
        {isAtMaxEngineRating ? 'Maximum' : 'Derived'}
      </span>
      <p
        className="text-text-theme-secondary col-span-full m-0 text-[13px] leading-snug tabular-nums"
        data-testid="structure-engine-rating-formula"
      >
        Rating = Walk MP × tonnage ({walkMP} × {tonnage} = {engineRating})
      </p>
      {isAtMaxEngineRating && (
        <p className="text-accent col-span-full text-xs">
          Warning: Maximum engine rating reached. Cannot increase Walk MP
          further.
        </p>
      )}
    </div>
  );
}
