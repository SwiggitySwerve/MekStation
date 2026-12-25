/**
 * Per-activation facts for a bot's actual opponents. Neither a session nor
 * other units' state is exposed to the bot. A blocked path requires an
 * elected spotter or a represented alternative before a mount is eligible.
 * MegaMek 48fcb2f64a1b3f2d575707ce5653dad64927b587
 * ComputeToHit.java:359-385,458-477,1673-1708, LosEffects.java:1536-1548.
 */
import type {
  IGameEvent,
  IGameState,
  IGameUnit,
  IHexGrid,
  IToHitModifierDetail,
  IUnitGameState,
} from '@/types/gameplay';
import type { IC3TargetingResult } from '@/utils/gameplay/c3Network';
import type { CriticalSlotManifest } from '@/utils/gameplay/criticalHitResolution/types';

import { shelterAbsorption } from '@/utils/gameplay/buildingShelter';
import { hydrateC3NetworkStateFromGameState } from '@/utils/gameplay/c3Network';
import { CALLED_SHOTS } from '@/utils/gameplay/calledShotsId';
import { narcHelpsToHit } from '@/utils/gameplay/designatorMarkers';
import {
  ghostTargetEffect,
  type IGhostTargetEffect,
} from '@/utils/gameplay/electronicWarfare/ghostTargets';
import { isIndirectFireCapable } from '@/utils/gameplay/indirectFire';
import { resolveIndirectFireLosContext } from '@/utils/gameplay/indirectFireSpotters';
import { calculateLOS, type ILOSResult } from '@/utils/gameplay/lineOfSight';
import { standUpTryHeat } from '@/utils/gameplay/movement/declaredHeat';
import { overheadArmsSight } from '@/utils/gameplay/overheadArms';
import { weaponRangeProfile } from '@/utils/gameplay/range';
import { recordedFiringFacts } from '@/utils/gameplay/recordedFiringFacts';
import { terrainFeaturesAt } from '@/utils/gameplay/sessionTerrain';
import { probeRelief } from '@/utils/gameplay/toHit/probeRelief';
import { volleyWeaponChoice } from '@/utils/gameplay/volleyFire';
import { weaponAttackDistance } from '@/utils/gameplay/weaponAttackDistance';
import { c3TargetingForAttack } from '@/utils/gameplay/weaponAttackRange';
import { prepareWeaponSight } from '@/utils/gameplay/weaponSight';

import type { IAIUnitState, IWeapon } from './types';

import { plannedLineOfSight } from './AILineOfSight';
import { weaponAsFiredAt } from './AILoadedWeapon';
import { targetsToMark } from './AITagMarks';

interface IAIIndirectSight {
  readonly penalty: number;
  /** A mortar that nobody spots for. */
  readonly blind: boolean;
  readonly spotterLos?: ILOSResult;
  readonly probeRelief: readonly IToHitModifierDetail[];
}

export interface IAIAttackSight {
  readonly direct: ILOSResult;
  /** That line as arm weapons see it, when Overhead Arms change it. */
  readonly fromArms?: ILOSResult;
  /** The active probe's relief on a direct shot. */
  readonly probeRelief: readonly IToHitModifierDetail[];
  readonly ghostTargets?: IGhostTargetEffect;
  readonly indirect: ReadonlyMap<string, IAIIndirectSight>;
  /** What the building around the target takes of each hit. */
  readonly shelter?: number;
}

/** A prone unit, a ProtoMech and a squad plan with what they may fire together. */
export function withVolleyFire(
  attacker: IAIUnitState,
  unit: IUnitGameState | undefined,
  optionalRules: readonly string[] | undefined,
): IAIUnitState {
  const kind = unit?.combatState?.kind;
  if (!unit || (!unit.prone && kind !== 'proto' && kind !== 'squad'))
    return attacker;
  const { weapons, groupByWeapon } = volleyWeaponChoice(
    unit,
    attacker.weapons,
    {
      optionalRules,
    },
  );
  return {
    ...attacker,
    weapons,
    ...(groupByWeapon?.size && { oneGroupFires: groupByWeapon }),
  };
}

export function withAttackSight(
  unit: IAIUnitState,
  targets: readonly IAIUnitState[],
  grid: IHexGrid | undefined,
  {
    currentState,
    events,
    optionalRules,
    rosterUnits,
    manifestsByUnit,
    environmentalConditions,
  }: {
    readonly currentState: IGameState;
    readonly events: readonly IGameEvent[];
    readonly optionalRules?: readonly string[];
    readonly rosterUnits?: readonly IGameUnit[];
    readonly manifestsByUnit?: ReadonlyMap<string, CriticalSlotManifest>;
    readonly environmentalConditions?: IAIUnitState['environmentalConditions'];
  },
): IAIUnitState {
  const state = currentState.units[unit.unitId];
  const standUpHeatThisTurn = state
    ? standUpTryHeat(
        events.filter(({ turn }) => turn === currentState.turn),
        state,
      )
    : 0;
  const attacker = withVolleyFire(
    standUpHeatThisTurn ? { ...unit, standUpHeatThisTurn } : unit,
    state,
    optionalRules,
  );
  const firingFacts = recordedFiringFacts(currentState, events, rosterUnits)?.[
    attacker.unitId
  ];
  const narcRule = narcHelpsToHit(optionalRules);
  const marks = targetsToMark(attacker, targets, currentState, events);
  const calledRule = optionalRules?.includes(CALLED_SHOTS) === true;
  const shooter =
    firingFacts ||
    environmentalConditions ||
    currentState.rangedRules ||
    narcRule ||
    calledRule ||
    marks
      ? {
          ...attacker,
          ...(currentState.rangedRules && {
            rangedRules: currentState.rangedRules,
          }),
          ...(environmentalConditions && { environmentalConditions }),
          ...(narcRule && { narcHelpsToHit: true }),
          ...(marks && { targetsToMark: marks }),
          ...(calledRule && { calledShots: true }),
          ...(firingFacts && { firingFacts }),
        }
      : attacker;
  if (!targets.length || !attacker.weapons.length) return shooter;
  const network = hydrateC3NetworkStateFromGameState(
    currentState,
    manifestsByUnit,
  );
  if (!grid && !network) return shooter;
  const losContext =
    grid &&
    resolveIndirectFireLosContext({
      grid,
      units: currentState.units,
      optionalRules,
      rosterUnits,
    });
  const sightByTarget = new Map<string, IAIAttackSight>();
  const c3BracketsByTarget = new Map<
    string,
    ReadonlyMap<string, IC3TargetingResult>
  >();
  for (const target of targets) {
    if (network?.networks.length) {
      const benefit = c3TargetingForAttack(attacker.unitId, network, {
        grid,
        combatState: currentState,
        optionalRules,
        losContext,
        targetPosition: target.position,
        targetId: target.unitId,
      });
      const brackets = new Map<string, IC3TargetingResult>();
      const distance = weaponAttackDistance(attacker, target);
      for (const weapon of attacker.weapons) {
        const result = benefit(
          weaponRangeProfile(weaponAsFiredAt(attacker, weapon, distance)),
        );
        if (result.benefitApplied) brackets.set(weapon.id, result);
      }
      if (brackets.size) c3BracketsByTarget.set(target.unitId, brackets);
    }
    if (!grid) continue;
    const { directLosOptions, directLosResult, indirectForWeapon } =
      prepareWeaponSight({
        currentState,
        events,
        grid,
        losContext,
        optionalRules,
        unitId: attacker.unitId,
        targetId: target.unitId,
        attackerPosition: attacker.position,
        targetPosition: target.position,
      });
    const fromArms = overheadArmsSight(
      currentState.units[attacker.unitId],
      'left_arm',
      directLosResult,
      () =>
        calculateLOS(
          attacker.position,
          target.position,
          grid,
          undefined,
          undefined,
          { ...directLosOptions, attackerHeightBonus: 1 },
        ),
    );
    const relief = (los: ILOSResult | undefined, lineFrom?: string | null) =>
      probeRelief({
        state: currentState,
        attackerId: attacker.unitId,
        targetId: target.unitId,
        interveningEffects: los?.hasLOS ? los.interveningTerrainEffects : [],
        targetTerrain: terrainFeaturesAt(grid, target.position),
        lineFrom,
        manifestsByUnit,
      });
    const indirect = new Map<string, IAIIndirectSight>();
    if (!directLosResult.hasLOS) {
      for (const weapon of attacker.weapons) {
        if (weapon.destroyed || !isWeaponIndirectCapable(weapon)) continue;
        const { resolution, spotterLosResult } = indirectForWeapon(
          weapon.id,
          weapon.name,
        );
        if (resolution.permitted && resolution.isIndirect) {
          indirect.set(weapon.id, {
            penalty: resolution.toHitPenalty,
            blind: resolution.basis === 'blind',
            spotterLos: spotterLosResult,
            probeRelief: relief(spotterLosResult, resolution.spotterId),
          });
        }
      }
    }
    const targetState = currentState.units[target.unitId];
    const shelter = targetState
      ? shelterAbsorption(
          {
            events,
            turn: currentState.turn,
            phase: currentState.phase,
            board: grid,
          },
          targetState,
          currentState.units[attacker.unitId],
        )
      : 0;
    const ghostTargets =
      state && targetState
        ? ghostTargetEffect(currentState, state, targetState)
        : undefined;
    sightByTarget.set(target.unitId, {
      direct: directLosResult,
      ...(ghostTargets && { ghostTargets }),
      ...(fromArms !== directLosResult && { fromArms }),
      probeRelief: relief(directLosResult),
      indirect,
      ...(shelter > 0 && { shelter }),
    });
  }
  return {
    ...shooter,
    ...(grid && { sightByTarget }),
    ...(c3BracketsByTarget.size && { c3BracketsByTarget }),
  };
}

function isWeaponIndirectCapable(weapon: IWeapon): boolean {
  return isIndirectFireCapable(weapon.id, weapon.name);
}

function isUnitAirborneForIndirect(
  unit: IAIUnitState,
  role: 'attacker' | 'target',
): boolean {
  if (unit.isAirborne !== undefined) return unit.isAirborne;
  const projected = unit.estimatedShotContext;
  if (!projected) return false;
  return (
    (role === 'attacker'
      ? projected.attackerState.isAirborne
      : projected.targetState.isAirborne) === true
  );
}

/**
 * A live activation supplies the elected spotter or beacon per mount.
 * Standalone board probes can assess capability only.
 */
export function canAttemptIndirectWithSight(
  attacker: IAIUnitState,
  target: IAIUnitState,
  weapon: IWeapon,
): boolean {
  const sight = attacker.sightByTarget?.get(target.unitId);
  return sight
    ? sight.indirect.has(weapon.id)
    : !isUnitAirborneForIndirect(attacker, 'attacker') &&
        !isUnitAirborneForIndirect(target, 'target') &&
        isWeaponIndirectCapable(weapon);
}

export function canWeaponsEngageWithGridLOS(
  attacker: IAIUnitState,
  target: IAIUnitState,
  weapons: readonly IWeapon[],
  grid: IHexGrid,
): boolean {
  const direct =
    attacker.sightByTarget?.get(target.unitId)?.direct ??
    plannedLineOfSight(attacker, target, grid);
  return (
    direct.hasLOS ||
    weapons.some((weapon) =>
      canAttemptIndirectWithSight(attacker, target, weapon),
    )
  );
}
