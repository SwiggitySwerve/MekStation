/** @spec openspec/specs/vehicle-unit-system/spec.md */
import React, { useCallback, useId } from 'react';

import {
  getVehicleMaxTonnage,
  getVehicleMinTonnage,
} from '@/services/construction/constructionConstants';
import { useVehicleStore } from '@/stores/useVehicleStore';
import { UnitType } from '@/types/unit/BattleMechInterfaces';

import { useDesignTonnageInput } from '../shared/useDesignTonnageInput';
import { customizerStyles as cs } from '../styles';
import { useVehicleWeightHeading } from './vehicleCheckFeedback';

export function VehicleTonnageField({
  readOnly,
}: {
  readOnly: boolean;
}): React.ReactElement {
  const id = useId();
  const problem = useVehicleWeightHeading('structure');
  const tonnage = useVehicleStore((s) => s.tonnage);
  const motionType = useVehicleStore((s) => s.motionType);
  const support = useVehicleStore(
    (s) => s.unitType === UnitType.SUPPORT_VEHICLE,
  );
  const isSuperheavy = useVehicleStore((s) => s.isSuperheavy);
  const setTonnage = useVehicleStore((s) => s.setTonnage);
  const minTonnage = getVehicleMinTonnage(support);
  const maxTonnageForMotion = getVehicleMaxTonnage(motionType, support);

  const handleTonnageChange = useCallback(
    (newTonnage: number) => {
      const clamped = Math.max(
        minTonnage,
        Math.min(maxTonnageForMotion, newTonnage),
      );
      setTonnage(clamped);
    },
    [setTonnage, minTonnage, maxTonnageForMotion],
  );

  const input = useDesignTonnageInput(tonnage, handleTonnageChange);
  return (
    <div className="mb-4">
      <label className={cs.text.label} htmlFor={`${id}-tonnage`}>
        Tonnage
      </label>
      <div className="mt-1 flex items-center gap-2">
        <input
          id={`${id}-tonnage`}
          type="number"
          {...input}
          min={minTonnage}
          max={maxTonnageForMotion}
          step={minTonnage}
          disabled={readOnly}
          className={`${cs.input.number} w-20`}
          data-testid="vehicle-tonnage-input"
          aria-describedby={problem ? `${id}-weight` : undefined}
        />
        <span className={cs.text.secondary}>t</span>
      </div>
      {problem && (
        <p
          id={`${id}-weight`}
          className={`${cs.text.valueNegative} mt-1 text-[0.8125rem]`}
        >
          {problem}
        </p>
      )}
      {isSuperheavy && (
        <p className="mt-1 text-xs text-amber-400">
          {support ? 'Large support vehicle' : 'Superheavy vehicle'}
        </p>
      )}
    </div>
  );
}
