/**
 * Battle Armor Structure Tab Component
 *
 * Configuration of BA chassis, weight class, motion type, and manipulators.
 */

import React, { useCallback, useEffect, useState } from 'react';

import { Input, Select } from '@/components/ui/Input';
import { useBattleArmorStore } from '@/stores/useBattleArmorStore';
import {
  BAWeightClass,
  BA_WEIGHT_CLASS_LIMITS,
} from '@/types/unit/BattleArmorInterfaces';
import {
  BattleArmorChassisType,
  BattleArmorWeightClass,
} from '@/types/unit/PersonnelInterfaces';
import {
  getBattleArmorMaxTrooperMassKg,
  validateTrooperMass,
} from '@/utils/construction/battlearmor/mass';
import { deriveBattleArmorSuitMassFromState } from '@/utils/construction/battlearmor/suitMass';
import { roundWeightToNearestKg } from '@/utils/physical/weightUtils';

import { EditorCard, UnitIdentityCard } from '../shared/EditorParts';
import { customizerStyles as cs } from '../styles';
import { BattleArmorManipulatorSection } from './BattleArmorManipulatorSection';
import { BattleArmorMovementSection } from './BattleArmorStructureTab.parts';

const toOptions = (values: string[]) =>
  values.map((value) => ({ value, label: value }));
const CHASSIS_TYPE_OPTIONS = toOptions(Object.values(BattleArmorChassisType));
const WEIGHT_CLASS_OPTIONS = toOptions(Object.values(BattleArmorWeightClass));

interface BattleArmorStructureTabProps {
  readOnly?: boolean;
}

export function BattleArmorStructureTab({
  readOnly = false,
}: BattleArmorStructureTabProps): React.ReactElement {
  const chassis = useBattleArmorStore((s) => s.chassis);
  const model = useBattleArmorStore((s) => s.model);
  const techBase = useBattleArmorStore((s) => s.techBase);
  const chassisType = useBattleArmorStore((s) => s.chassisType);
  const weightClass = useBattleArmorStore((s) => s.weightClass);
  const weightPerTrooper = useBattleArmorStore((s) => s.weightPerTrooper);
  const squadSize = useBattleArmorStore((s) => s.squadSize);
  const suitMassState = useBattleArmorStore((s) => s);

  const setChassis = useBattleArmorStore((s) => s.setChassis);
  const setModel = useBattleArmorStore((s) => s.setModel);
  const setTechBase = useBattleArmorStore((s) => s.setTechBase);
  const setChassisType = useBattleArmorStore((s) => s.setChassisType);
  const setWeightClass = useBattleArmorStore((s) => s.setWeightClass);
  const setWeightPerTrooper = useBattleArmorStore((s) => s.setWeightPerTrooper);

  const maxMassKg = getBattleArmorMaxTrooperMassKg(weightClass);
  const trooperMassValidation = validateTrooperMass(
    weightPerTrooper,
    weightClass,
  );
  const suitMassReport = deriveBattleArmorSuitMassFromState(suitMassState);
  const [invalidMassInput, setInvalidMassInput] = useState<{
    readonly raw: string;
    readonly error: string;
  } | null>(null);

  useEffect(() => {
    setInvalidMassInput(null);
  }, [weightPerTrooper]);

  const handleWeightPerTrooperChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      if (readOnly) return;
      const raw = e.target.value;
      if (raw.trim() === '') {
        setInvalidMassInput({
          raw: '',
          error:
            validateTrooperMass(Number.NaN, weightClass).errors[0] ??
            'Trooper mass must be a positive finite number',
        });
        return;
      }
      const parsed = Number(raw);
      if (
        !Number.isFinite(parsed) ||
        parsed <= 0 ||
        !Number.isSafeInteger(Math.round(parsed))
      ) {
        setInvalidMassInput({
          raw,
          error:
            validateTrooperMass(parsed, weightClass).errors[0] ??
            'Trooper mass must be a positive finite number',
        });
        return;
      }
      setInvalidMassInput(null);
      setWeightPerTrooper(parsed);
    },
    [readOnly, setWeightPerTrooper, weightClass],
  );

  const displayedMassError =
    invalidMassInput?.error ??
    (!trooperMassValidation.isValid
      ? !Number.isFinite(weightPerTrooper) &&
        !suitMassReport.available &&
        suitMassReport.unavailableReason
        ? `${trooperMassValidation.errors[0]} — ${suitMassReport.unavailableReason}`
        : trooperMassValidation.errors[0]
      : undefined);

  const massInputInvalid =
    invalidMassInput !== null || !trooperMassValidation.isValid;
  const displayedMassValue =
    invalidMassInput !== null
      ? invalidMassInput.raw
      : Number.isFinite(weightPerTrooper)
        ? weightPerTrooper
        : '';
  const squadBudgetTons = Number.isFinite(maxMassKg)
    ? roundWeightToNearestKg((maxMassKg * squadSize) / 1000)
    : Number.NaN;
  const squadActualTons =
    Number.isFinite(weightPerTrooper) && weightPerTrooper > 0
      ? suitMassReport.available &&
        weightPerTrooper === suitMassReport.perSuitMassKg
        ? suitMassReport.squadActualMassTons
        : roundWeightToNearestKg((weightPerTrooper * squadSize) / 1000)
      : Number.NaN;

  return (
    <div className="space-y-6">
      <UnitIdentityCard
        chassis={chassis}
        model={model}
        techBase={techBase}
        readOnly={readOnly}
        onChassisChange={setChassis}
        onModelChange={setModel}
        onTechBaseChange={setTechBase}
      />

      <EditorCard title="Chassis Configuration">
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          <Select
            variant="compact"
            label="Chassis Type"
            value={chassisType}
            onChange={(e) =>
              !readOnly &&
              setChassisType(e.target.value as BattleArmorChassisType)
            }
            disabled={readOnly}
            options={CHASSIS_TYPE_OPTIONS}
          />
          <Select
            variant="compact"
            label="Weight Class"
            value={weightClass}
            onChange={(e) =>
              !readOnly &&
              setWeightClass(e.target.value as BattleArmorWeightClass)
            }
            disabled={readOnly}
            options={WEIGHT_CLASS_OPTIONS}
          />
          <div>
            <Input
              id="ba-weight-per-trooper"
              variant="compact"
              label="Weight/Trooper (kg)"
              type="number"
              value={displayedMassValue}
              onChange={handleWeightPerTrooperChange}
              disabled={readOnly}
              min={1}
              max={BA_WEIGHT_CLASS_LIMITS[BAWeightClass.ASSAULT].maxMassKg}
              step={1}
              aria-invalid={massInputInvalid}
            />
            {!massInputInvalid ? (
              <p
                data-testid="ba-trooper-mass-summary"
                className={cs.text.secondary}
              >
                {weightPerTrooper} / {maxMassKg} kg max
              </p>
            ) : (
              <p
                role="alert"
                data-testid="ba-trooper-mass-error"
                className="mt-1 text-xs text-red-400"
              >
                {displayedMassError}
              </p>
            )}
            <p
              data-testid="ba-squad-mass-summary"
              className={cs.text.secondary}
            >
              Squad:{' '}
              {Number.isFinite(squadActualTons)
                ? `${squadActualTons} t actual`
                : 'mass unavailable'}{' '}
              /{' '}
              {Number.isFinite(squadBudgetTons)
                ? `${squadBudgetTons} t class budget`
                : 'budget unknown'}{' '}
              · {squadSize} t transport
            </p>
          </div>
        </div>
      </EditorCard>

      <BattleArmorMovementSection readOnly={readOnly} />

      <BattleArmorManipulatorSection readOnly={readOnly} />
    </div>
  );
}
