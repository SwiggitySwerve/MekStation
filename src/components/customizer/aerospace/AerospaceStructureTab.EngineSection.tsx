import React, { useId, useState } from 'react';

import { Input, Select } from '@/components/ui/Input';
import { Stepper } from '@/components/ui/Stepper';
import { useAerospaceStore } from '@/stores/useAerospaceStore';
import { EngineType } from '@/types/construction/EngineType';
import {
  AerospaceEngineType,
  AerospaceSubType,
} from '@/types/unit/AerospaceInterfaces';
import { fwsEditorFuelMetrics } from '@/utils/construction/aerospace/fixedWingSupportEditorFuel';
import { isSmallSupportVehicle } from '@/utils/construction/vehicle/engine';

import { DerivedValue } from '../shared/EditorParts';
import { customizerStyles as cs } from '../styles';
import { SelectOptions } from '../tabs/SelectOptions';
import {
  AEROSPACE_ENGINE_TYPE_OPTIONS,
  LEGACY_ENGINE_TYPE_OPTIONS,
} from './AerospaceStructureTab.constants';

interface EngineSectionProps {
  readOnly: boolean;
}

/** Fuel of a support design, edited as points or as mass. */
function SupportFuelFields({ readOnly }: EngineSectionProps) {
  const rateId = useId();
  const small = useAerospaceStore((state) =>
    isSmallSupportVehicle(state.tonnage),
  );
  const kgPerPoint = useAerospaceStore(
    (state) => fwsEditorFuelMetrics(state).kgPerPoint,
  );
  const points = useAerospaceStore((state) => state.fuelPoints);
  const tons = useAerospaceStore((state) => state.fuelTons);
  const setPoints = useAerospaceStore((state) => state.setFuelPoints);
  const setTons = useAerospaceStore((state) => state.setFuelTons);
  // Preserve the text while typing a multi-digit kilogram or fractional ton
  // value. Show the charged quantity when the edit finishes.
  const [massEdit, setMassEdit] = useState<string>();
  const disabled = readOnly || kgPerPoint === 0;
  const mass = tons === undefined ? '' : small ? Math.round(tons * 1000) : tons;
  return (
    <div className="grid grid-cols-2 gap-2">
      <Input
        variant="compact"
        label="Fuel Points"
        type="number"
        min={0}
        step={1}
        disabled={disabled}
        value={points}
        onChange={(event) => {
          setMassEdit(undefined);
          setPoints(event.currentTarget.valueAsNumber);
        }}
        aria-describedby={rateId}
      />
      <Input
        variant="compact"
        label={`Fuel Mass (${small ? 'kg' : 't'})`}
        type="number"
        min={0}
        step={small ? kgPerPoint || 1 : 0.5}
        disabled={disabled || kgPerPoint === undefined}
        value={disabled || kgPerPoint === undefined ? mass : (massEdit ?? mass)}
        onChange={(event) => {
          const { value, valueAsNumber } = event.currentTarget;
          if (event.currentTarget === document.activeElement)
            setMassEdit(value);
          setTons(small ? valueAsNumber / 1000 : valueAsNumber);
        }}
        onBlur={() => setMassEdit(undefined)}
        aria-describedby={rateId}
      />
      <p
        id={rateId}
        className="text-text-theme-secondary col-span-2 text-xs"
        aria-live="polite"
      >
        {kgPerPoint === undefined
          ? 'Fuel mass unavailable. Check the support engine and its tech rating.'
          : kgPerPoint === 0
            ? 'This configuration requires no fuel.'
            : `${kgPerPoint} kg per fuel point`}
      </p>
    </div>
  );
}

export function EngineSection({
  readOnly,
}: EngineSectionProps): React.ReactElement {
  const isSupport = useAerospaceStore((s) => s.isFixedWingSupport);
  // Only conventional fighters are limited to ICE or Fuel Cell
  // (thrustCalculations.ts LEGAL_ENGINES_BY_SUBTYPE).
  const isConventionalFighter = useAerospaceStore(
    (s) =>
      !s.isFixedWingSupport &&
      s.aerospaceSubType === AerospaceSubType.CONVENTIONAL_FIGHTER,
  );
  const tonnage = useAerospaceStore((s) => s.tonnage);
  const engineType = useAerospaceStore((s) => s.engineType);
  const aerospaceEngineType = useAerospaceStore((s) => s.aerospaceEngineType);
  const engineRating = useAerospaceStore((s) => s.engineRating);
  const safeThrust = useAerospaceStore((s) => s.safeThrust);
  const maxThrust = useAerospaceStore((s) => s.maxThrust);
  const fuelTons = useAerospaceStore((s) => s.fuelTons);
  const fuelPoints = useAerospaceStore((s) => s.fuelPoints);

  const setEngineType = useAerospaceStore((s) => s.setEngineType);
  const setAerospaceEngineType = useAerospaceStore(
    (s) => s.setAerospaceEngineType,
  );
  const setSafeThrust = useAerospaceStore((s) => s.setSafeThrust);
  const setFuelTons = useAerospaceStore((s) => s.setFuelTons);

  return (
    <section data-testid="aerospace-engine-section">
      <h3 className={cs.text.sectionTitle}>Engine & Movement</h3>

      <div className="space-y-4">
        {/* Aerospace Engine Type (construction-canonical) */}
        <Select
          variant="compact"
          label="Engine Type"
          description={
            isConventionalFighter
              ? 'Conventional fighters: ICE or Fuel Cell only'
              : undefined
          }
          value={aerospaceEngineType}
          onChange={(event) =>
            setAerospaceEngineType(event.target.value as AerospaceEngineType)
          }
          disabled={readOnly}
          data-testid="aerospace-engine-type-select"
        >
          <SelectOptions options={AEROSPACE_ENGINE_TYPE_OPTIONS} />
        </Select>

        {/* Legacy Engine Type (for UI compatibility with existing toolchain) */}
        <Select
          variant="compact"
          label="Engine Profile (Legacy)"
          value={engineType}
          onChange={(event) => setEngineType(event.target.value as EngineType)}
          disabled={readOnly}
          data-testid="aerospace-legacy-engine-select"
        >
          <SelectOptions options={LEGACY_ENGINE_TYPE_OPTIONS} />
        </Select>

        <div>
          <div className={cs.text.label}>Safe Thrust</div>
          <div className="mt-1 flex items-center gap-2">
            <Stepper
              label="Safe Thrust"
              value={safeThrust}
              min={1}
              max={12}
              onChange={(next) =>
                setSafeThrust(Math.max(1, Math.min(12, next)))
              }
              disabled={readOnly}
              testIds={{
                decrease: 'aerospace-thrust-decrease',
                input: 'aerospace-safe-thrust-input',
                increase: 'aerospace-thrust-increase',
              }}
            />
            <span
              className={cs.text.secondary}
              data-testid="aerospace-max-thrust"
            >
              (Max: {maxThrust})
            </span>
          </div>
        </div>

        <DerivedValue label="Engine Rating">{engineRating}</DerivedValue>

        {isSupport ? (
          <SupportFuelFields readOnly={readOnly} />
        ) : (
          <Input
            variant="compact"
            label="Fuel Tonnage"
            description={`${fuelPoints} fuel points (${aerospaceEngineType})`}
            type="number"
            value={fuelTons}
            onChange={(event) => setFuelTons(Number(event.target.value))}
            min={0}
            max={tonnage}
            step={0.5}
            disabled={readOnly}
            data-testid="aerospace-fuel-tons-input"
          />
        )}
      </div>
    </section>
  );
}
