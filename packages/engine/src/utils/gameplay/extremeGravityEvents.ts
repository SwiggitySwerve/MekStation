import type { ICombatLog } from '@/types/gameplay/GameSessionStateTypes';

import { DEFAULT_PILOTING } from '@/constants/PilotConstants';
import {
  GamePhase,
  type IGameEvent,
  type IHexGrid,
  type IUnitGameState,
  type IGameUnit,
} from '@/types/gameplay';
import { entryAt } from '@/utils/indexed';

import type { IExtremeGravityCheck } from './movement/extremeGravity';

import { lostThisPhase } from './criticalHitResolution/phaseLosses';
import { resolveInternalDamage } from './damage';
import { type D6Roller, roll2d6 } from './diceTypes';
import { createPSRResolvedEvent, createPSRTriggeredEvent } from './gameEvents';
import { buildDamageStateFromUnit } from './gameSessionAttackResolutionHelpers';
import { appendEvent } from './gameSessionCore';
import { appendPhysicalLocationDamage } from './gameSessionPhysicalLocationDamage';
import { emitVehicleStructureDamage } from './gameSessionVehicleAttackResolution';
import { DEFAULT_COMPONENT_DAMAGE } from './gameState/initialization';
import { isGyroDestroyedForType } from './gyroRules';
import { buildNativeDamageBatch } from './nativeAttackHitEvents';
import { resolvePSR } from './pilotingSkillRolls';
import { buildPsrUnitModifierInputs } from './pilotingSkillRolls/unitModifierInputs';
import { drivingTarget } from './vehicleAirborneCrash';

interface IExtremeGravityRoll {
  readonly unitId: string;
  readonly check: IExtremeGravityCheck;
  readonly d6Roller: D6Roller;
  readonly grid: IHexGrid;
}

/**
 * The check of one move, rolled at once: the trigger, the roll and, on a
 * failure, the structure damage. The unit does not fall (MegaMek 48fcb2f64
 * TWGameManager.java:18248-18340).
 */
export function extremeGravityEvents(
  log: ICombatLog,
  { unitId, check, d6Roller, grid }: IExtremeGravityRoll,
): readonly IGameEvent[] {
  const unit = log.currentState.units[unitId];
  if (!unit || unit.destroyed) return [];
  // The simulator's log has no roster; its units carry all it needs.
  const roster = log.units?.find((entry) => entry.id === unitId);
  const piloting = unit.piloting ?? roster?.piloting ?? DEFAULT_PILOTING;
  const { turn } = log.currentState;
  const phase = GamePhase.Movement;
  const { psr, damage } = check;
  const vehicle =
    unit.combatState?.kind === 'vehicle' ? unit.combatState.state : undefined;

  let current = appendEvent(
    log,
    createPSRTriggeredEvent({
      gameId: log.id,
      sequence: log.events.length,
      turn,
      phase,
      unitId,
      reason: psr.reason,
      reasonCode: psr.reasonCode,
      additionalModifier: psr.additionalModifier,
      triggerSource: psr.triggerSource,
      basePilotingSkill: piloting,
    }),
  );
  const result = rollCheck(
    { unit, roster, piloting, grid, optionalRules: log.config.optionalRules },
    check,
    d6Roller,
  );
  current = appendEvent(
    current,
    createPSRResolvedEvent({
      gameId: log.id,
      sequence: current.events.length,
      turn,
      phase,
      unitId,
      reason: psr.reason,
      reasonCode: psr.reasonCode,
      ...result,
    }),
  );

  if (!result.passed && vehicle) {
    const events = buildNativeDamageBatch(
      {
        gameId: log.id,
        turn,
        phase,
        history: current.events,
        targetId: unitId,
        attackerId: unitId,
      },
      (output) =>
        emitVehicleStructureDamage(
          {
            attackerId: unitId,
            targetId: unitId,
            targetState: entryAt(current.currentState.units, unitId),
            roster: log.units,
            weaponId: 'extreme-gravity',
            weaponData: {
              weaponId: 'extreme-gravity',
              weaponName: 'Extreme Gravity',
              damage,
              heat: 0,
            },
            attackRollTotal: 0,
            toHitNumber: 0,
            attackDirection: 'front',
            diceRoller: () => roll2d6(d6Roller),
            d6Roller,
            physical: true,
          },
          vehicle,
          output,
        ),
    );
    current = events
      .map((event) => ({ ...event, phase }))
      .reduce(appendEvent, current);
  } else if (!result.passed) {
    // TWGameManager.java:29961-29970: each leg; a quad's arms are legs too.
    for (const location of unit.isQuad
      ? (['left_arm', 'right_arm', 'left_leg', 'right_leg'] as const)
      : (['left_leg', 'right_leg'] as const)) {
      const target = entryAt(current.currentState.units, unitId);
      if (target.destroyed) break;
      const { criticalContext, ...state } = buildDamageStateFromUnit(target);
      current = appendPhysicalLocationDamage({
        session: current,
        turn,
        phase,
        unitId,
        sourceUnitId: unitId,
        d6Roller,
        damageResult: resolveInternalDamage(
          {
            ...state,
            turn,
            criticalContext: criticalContext && {
              ...criticalContext,
              lostThisPhase: lostThisPhase(current.events, unitId, turn, phase),
            },
          },
          location,
          damage,
          d6Roller,
        ),
      });
    }
  }
  return current.events.slice(log.events.length);
}

/** Rolls `check` against a battle when called; nothing without one. */
export function gravityRoll<Log extends ICombatLog>(
  unitId: string,
  check: IExtremeGravityCheck | null,
  d6Roller: D6Roller,
  grid: IHexGrid,
): ((log: Log) => Log) | undefined {
  return check
    ? (log) =>
        extremeGravityEvents(log, { unitId, check, d6Roller, grid }).reduce(
          (next, event) => appendEvent(next, event),
          log,
        )
    : undefined;
}

/** The roll: driving skill and the ground for a vehicle, a piloting roll for a
 * 'Mech. */
function rollCheck(
  {
    unit,
    roster,
    piloting,
    grid,
    optionalRules,
  }: {
    readonly unit: IUnitGameState;
    readonly roster?: IGameUnit;
    readonly piloting: number;
    readonly grid: IHexGrid;
    readonly optionalRules: readonly string[] | undefined;
  },
  { psr }: IExtremeGravityCheck,
  d6Roller: D6Roller,
): {
  readonly targetNumber: number;
  readonly roll: number;
  readonly modifiers: number;
  readonly passed: boolean;
} {
  const failed = { targetNumber: 0, roll: 0, modifiers: 0, passed: false };
  if (!unit.pilotConscious) return failed;
  if (unit.combatState?.kind === 'vehicle') {
    const modifiers = psr.additionalModifier;
    const targetNumber =
      drivingTarget({ unit, vehicle: unit.combatState.state }) + modifiers;
    const roll = roll2d6(d6Roller).total;
    return { targetNumber, roll, modifiers, passed: roll >= targetNumber };
  }
  const componentDamage = unit.componentDamage;
  if (
    componentDamage &&
    isGyroDestroyedForType(componentDamage, unit.gyroType ?? roster?.gyroType, {
      optionalRules,
    })
  )
    return failed;
  const result = resolvePSR({
    ...buildPsrUnitModifierInputs(unit, { grid }, roster),
    pilotingSkill: piloting,
    optionalRules,
    psr,
    componentDamage: componentDamage ?? DEFAULT_COMPONENT_DAMAGE,
    pilotWounds: unit.pilotWounds,
    diceRoller: d6Roller,
  });
  return {
    targetNumber: result.targetNumber,
    roll: result.roll,
    modifiers: result.modifiers.reduce((sum, item) => sum + item.value, 0),
    passed: result.passed,
  };
}
