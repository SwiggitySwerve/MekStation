/**
 * Aerospace Structure Tab — Engine & Movement Section
 *
 * Engine type (canonical + legacy), safe thrust, max thrust, engine rating,
 * and fuel. Fixed-wing support designs store integer points and display
 * the charge at the current support engine rating.
 *
 * Extracted from AerospaceStructureTab.tsx during section decomposition.
 */

import React, { useCallback, useId, useState } from 'react';

import { useAerospaceStore } from '@/stores/useAerospaceStore';
import { EngineType } from '@/types/construction/EngineType';
import {
  AerospaceEngineType,
  AerospaceSubType,
} from '@/types/unit/AerospaceInterfaces';
import { fwsEditorFuelMetrics } from '@/utils/construction/aerospace/fixedWingSupportEditorFuel';
import { isSmallSupportVehicle } from '@/utils/construction/vehicle/engine';

import { customizerStyles as cs } from '../styles';
import { SelectOptions } from '../tabs/SelectOptions';
import {
  AEROSPACE_ENGINE_TYPE_OPTIONS,
  LEGACY_ENGINE_TYPE_OPTIONS,
} from './AerospaceStructureTab.constants';

interface EngineSectionProps {
  readOnly: boolean;
}

function SupportFuelFields({ readOnly }: EngineSectionProps) {
  const id = useId();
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
    <div className="mb-4 grid grid-cols-2 gap-2">
      <div>
        <label className={cs.text.label} htmlFor={id + '-points'}>
          Fuel Points
        </label>
        <input
          id={id + '-points'}
          type="number"
          min={0}
          step={1}
          disabled={disabled}
          className={`${cs.input.full} mt-1`}
          value={points}
          onChange={(event) => {
            setMassEdit(undefined);
            setPoints(event.currentTarget.valueAsNumber);
          }}
          aria-describedby={id + '-rate'}
        />
      </div>
      <div>
        <label className={cs.text.label} htmlFor={id + '-mass'}>
          Fuel Mass ({small ? 'kg' : 't'})
        </label>
        <input
          id={id + '-mass'}
          type="number"
          min={0}
          step={small ? kgPerPoint || 1 : 0.5}
          disabled={disabled || kgPerPoint === undefined}
          className={`${cs.input.full} mt-1`}
          value={
            disabled || kgPerPoint === undefined ? mass : (massEdit ?? mass)
          }
          onChange={(event) => {
            const { value, valueAsNumber } = event.currentTarget;
            if (event.currentTarget === document.activeElement)
              setMassEdit(value);
            setTons(small ? valueAsNumber / 1000 : valueAsNumber);
          }}
          onBlur={() => setMassEdit(undefined)}
          aria-describedby={id + '-rate'}
        />
      </div>
      <p
        id={id + '-rate'}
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
  const id = useId();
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

  const handleAerospaceEngineTypeChange = useCallback(
    (e: React.ChangeEvent<HTMLSelectElement>) => {
      setAerospaceEngineType(e.target.value as AerospaceEngineType);
    },
    [setAerospaceEngineType],
  );

  const handleLegacyEngineTypeChange = useCallback(
    (e: React.ChangeEvent<HTMLSelectElement>) => {
      setEngineType(e.target.value as EngineType);
    },
    [setEngineType],
  );

  const handleThrustChange = useCallback(
    (delta: number) => {
      const newThrust = Math.max(1, Math.min(12, safeThrust + delta));
      setSafeThrust(newThrust);
    },
    [safeThrust, setSafeThrust],
  );

  const handleFuelTonsChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const val = Number(e.target.value);
      setFuelTons(val);
    },
    [setFuelTons],
  );

  return (
    <section data-testid="aerospace-engine-section">
      <h3 className={cs.text.sectionTitle}>Engine & Movement</h3>

      {/* Aerospace Engine Type (construction-canonical) */}
      <div className="mb-4">
        <label className={cs.text.label}>Engine Type</label>
        <select
          value={aerospaceEngineType}
          onChange={handleAerospaceEngineTypeChange}
          disabled={readOnly}
          className={`${cs.select.full} mt-1`}
          data-testid="aerospace-engine-type-select"
        >
          <SelectOptions options={AEROSPACE_ENGINE_TYPE_OPTIONS} />
        </select>
        {isConventionalFighter && (
          <p className="text-text-theme-secondary mt-1 text-xs">
            Conventional fighters: ICE or Fuel Cell only
          </p>
        )}
      </div>

      {/* Legacy Engine Type (for UI compatibility with existing toolchain) */}
      <div className="mb-4">
        <label className={cs.text.label}>Engine Profile (Legacy)</label>
        <select
          value={engineType}
          onChange={handleLegacyEngineTypeChange}
          disabled={readOnly}
          className={`${cs.select.full} mt-1`}
          data-testid="aerospace-legacy-engine-select"
        >
          <SelectOptions options={LEGACY_ENGINE_TYPE_OPTIONS} />
        </select>
      </div>

      {/* Safe Thrust */}
      <div className="mb-4">
        <label className={cs.text.label}>Safe Thrust</label>
        <div className="mt-1 flex items-center gap-2">
          <button
            onClick={() => handleThrustChange(-1)}
            disabled={readOnly || safeThrust <= 1}
            className={cs.button.stepperLeft}
            data-testid="aerospace-thrust-decrease"
          >
            -
          </button>
          <input
            type="number"
            value={safeThrust}
            readOnly
            className={`${cs.input.number} w-16`}
            data-testid="aerospace-safe-thrust-input"
          />
          <button
            onClick={() => handleThrustChange(1)}
            disabled={readOnly || safeThrust >= 12}
            className={cs.button.stepperRight}
            data-testid="aerospace-thrust-increase"
          >
            +
          </button>
          <span
            className={cs.text.secondary}
            data-testid="aerospace-max-thrust"
          >
            (Max: {maxThrust})
          </span>
        </div>
      </div>

      {/* Engine Rating (calculated) */}
      <div className="mb-4">
        <label className={cs.text.label}>Engine Rating</label>
        <div
          className={`${cs.input.full} bg-surface-base mt-1 cursor-not-allowed`}
        >
          {engineRating}
        </div>
      </div>

      {isSupport ? (
        <SupportFuelFields readOnly={readOnly} />
      ) : (
        <div className="mb-4">
          <label className={cs.text.label} htmlFor={id}>
            Fuel Tonnage
          </label>
          <input
            id={id}
            type="number"
            value={fuelTons}
            onChange={handleFuelTonsChange}
            min={0}
            max={tonnage}
            step={0.5}
            disabled={readOnly}
            className={`${cs.input.full} mt-1`}
            data-testid="aerospace-fuel-tons-input"
          />
          <p className="text-text-theme-secondary mt-1 text-xs">
            {fuelPoints} fuel points ({aerospaceEngineType})
          </p>
        </div>
      )}
    </section>
  );
}
