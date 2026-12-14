/**
 * Battle Armor Structure Tab Component
 *
 * Configuration of BA chassis, weight class, motion type, and manipulators.
 *
 * @spec openspec/changes/add-multi-unit-type-support/tasks.md Phase 5.1.2
 */

import React, { useCallback, useEffect, useState } from 'react';

import { useBattleArmorStore } from '@/stores/useBattleArmorStore';
import { TechBase } from '@/types/enums/TechBase';
import {
  BAWeightClass,
  BA_WEIGHT_CLASS_LIMITS,
} from '@/types/unit/BattleArmorInterfaces';
import {
  BattleArmorChassisType,
  BattleArmorWeightClass,
  ManipulatorType,
} from '@/types/unit/PersonnelInterfaces';
import {
  getBattleArmorMaxTrooperMassKg,
  validateTrooperMass,
} from '@/utils/construction/battlearmor/mass';
import { deriveBattleArmorSuitMassFromState } from '@/utils/construction/battlearmor/suitMass';
import { roundWeightToNearestKg } from '@/utils/physical/weightUtils';

import { customizerStyles as cs } from '../styles';
import { BattleArmorMovementSection } from './BattleArmorStructureTab.parts';

// =============================================================================
// Constants
// =============================================================================

const CHASSIS_TYPE_OPTIONS = Object.values(BattleArmorChassisType);
const WEIGHT_CLASS_OPTIONS = Object.values(BattleArmorWeightClass);
const MANIPULATOR_OPTIONS = Object.values(ManipulatorType);

// =============================================================================
// Types
// =============================================================================

interface BattleArmorStructureTabProps {
  readOnly?: boolean;
}

// =============================================================================
// Component
// =============================================================================

export function BattleArmorStructureTab({
  readOnly = false,
}: BattleArmorStructureTabProps): React.ReactElement {
  // Get state from store
  const chassis = useBattleArmorStore((s) => s.chassis);
  const model = useBattleArmorStore((s) => s.model);
  const techBase = useBattleArmorStore((s) => s.techBase);
  const chassisType = useBattleArmorStore((s) => s.chassisType);
  const weightClass = useBattleArmorStore((s) => s.weightClass);
  const weightPerTrooper = useBattleArmorStore((s) => s.weightPerTrooper);
  const squadSize = useBattleArmorStore((s) => s.squadSize);
  const leftManipulator = useBattleArmorStore((s) => s.leftManipulator);
  const rightManipulator = useBattleArmorStore((s) => s.rightManipulator);
  const suitMassState = useBattleArmorStore((s) => s);

  // Get actions
  const setChassis = useBattleArmorStore((s) => s.setChassis);
  const setModel = useBattleArmorStore((s) => s.setModel);
  const setTechBase = useBattleArmorStore((s) => s.setTechBase);
  const setChassisType = useBattleArmorStore((s) => s.setChassisType);
  const setWeightClass = useBattleArmorStore((s) => s.setWeightClass);
  const setWeightPerTrooper = useBattleArmorStore((s) => s.setWeightPerTrooper);
  const setLeftManipulator = useBattleArmorStore((s) => s.setLeftManipulator);
  const setRightManipulator = useBattleArmorStore((s) => s.setRightManipulator);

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

  // Handlers
  const handleChassisChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      if (!readOnly) setChassis(e.target.value);
    },
    [setChassis, readOnly],
  );

  const handleModelChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      if (!readOnly) setModel(e.target.value);
    },
    [setModel, readOnly],
  );

  return (
    <div className="space-y-6">
      {/* Identity Section */}
      <div className={cs.panel.main}>
        <h3 className={cs.text.sectionTitle}>Identity</h3>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <div>
            <label className={cs.text.label}>Chassis Name</label>
            <input
              type="text"
              value={chassis}
              onChange={handleChassisChange}
              disabled={readOnly}
              className={cs.input.full}
            />
          </div>
          <div>
            <label className={cs.text.label}>Model/Variant</label>
            <input
              type="text"
              value={model}
              onChange={handleModelChange}
              disabled={readOnly}
              className={cs.input.full}
            />
          </div>
          <div>
            <label className={cs.text.label}>Tech Base</label>
            <select
              value={techBase}
              onChange={(e) =>
                !readOnly && setTechBase(e.target.value as TechBase)
              }
              disabled={readOnly}
              className={cs.select.full}
            >
              <option value={TechBase.INNER_SPHERE}>Inner Sphere</option>
              <option value={TechBase.CLAN}>Clan</option>
            </select>
          </div>
        </div>
      </div>

      {/* Chassis Configuration */}
      <div className={cs.panel.main}>
        <h3 className={cs.text.sectionTitle}>Chassis Configuration</h3>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          <div>
            <label className={cs.text.label}>Chassis Type</label>
            <select
              value={chassisType}
              onChange={(e) =>
                !readOnly &&
                setChassisType(e.target.value as BattleArmorChassisType)
              }
              disabled={readOnly}
              className={cs.select.full}
            >
              {CHASSIS_TYPE_OPTIONS.map((type) => (
                <option key={type} value={type}>
                  {type}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className={cs.text.label}>Weight Class</label>
            <select
              value={weightClass}
              onChange={(e) =>
                !readOnly &&
                setWeightClass(e.target.value as BattleArmorWeightClass)
              }
              disabled={readOnly}
              className={cs.select.full}
            >
              {WEIGHT_CLASS_OPTIONS.map((wc) => (
                <option key={wc} value={wc}>
                  {wc}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="ba-weight-per-trooper" className={cs.text.label}>
              Weight/Trooper (kg)
            </label>
            <input
              id="ba-weight-per-trooper"
              type="number"
              value={displayedMassValue}
              onChange={handleWeightPerTrooperChange}
              disabled={readOnly}
              min={1}
              max={BA_WEIGHT_CLASS_LIMITS[BAWeightClass.ASSAULT].maxMassKg}
              step={1}
              aria-invalid={massInputInvalid}
              className={cs.input.full}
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
      </div>

      {/* Movement */}
      <BattleArmorMovementSection readOnly={readOnly} />

      {/* Manipulators */}
      <div className={cs.panel.main}>
        <h3 className={cs.text.sectionTitle}>Manipulators</h3>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <div>
            <label className={cs.text.label}>Left Manipulator</label>
            <select
              value={leftManipulator}
              onChange={(e) =>
                !readOnly &&
                setLeftManipulator(e.target.value as ManipulatorType)
              }
              disabled={readOnly}
              className={cs.select.full}
            >
              {MANIPULATOR_OPTIONS.map((type) => (
                <option key={type} value={type}>
                  {type}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className={cs.text.label}>Right Manipulator</label>
            <select
              value={rightManipulator}
              onChange={(e) =>
                !readOnly &&
                setRightManipulator(e.target.value as ManipulatorType)
              }
              disabled={readOnly}
              className={cs.select.full}
            >
              {MANIPULATOR_OPTIONS.map((type) => (
                <option key={type} value={type}>
                  {type}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>
    </div>
  );
}

export default BattleArmorStructureTab;
