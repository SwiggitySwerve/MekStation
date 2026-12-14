/** @spec openspec/specs/to-hit-resolution/spec.md */
import type { IC3NetworkState } from '@/utils/gameplay/c3Network';

import {
  IAttackerState,
  IGameState,
  IHexGrid,
  ITargetState,
  RangeBracket,
} from '@/types/gameplay';
import { calculateGroundToAirAltitudeModifier } from '@/utils/gameplay/aerospace/groundToAir';
import { buildC3TargetingOptions } from '@/utils/gameplay/combatProjection.conditions';
import { isGroundToGroundGameAttack } from '@/utils/gameplay/groundToGround';
import { weaponRangeProfile } from '@/utils/gameplay/range';
import { strictestApplicableMinimumRange } from '@/utils/gameplay/range';
import {
  calculateToHit,
  calculateToHitWithC3,
  combineAttackModifiers,
  type ISemiGuidedTagToHitContext,
} from '@/utils/gameplay/toHit';

import type { IWeapon } from '../../ai/types';

export function calculateWeaponAttackToHit(options: {
  readonly attackerState: IAttackerState;
  readonly targetState: ITargetState;
  readonly rangeBracket: RangeBracket;
  readonly distance: number;
  readonly attackerId: string;
  readonly attackerUnit?: IGameState['units'][string];
  readonly targetUnit?: IGameState['units'][string];
  readonly targetPosition: IGameState['units'][string]['position'];
  readonly weapon: IWeapon;
  readonly c3State: IC3NetworkState | undefined;
  readonly isIndirectFire: boolean;
  readonly optionalRules: readonly string[] | undefined;
  readonly grid: IHexGrid | undefined;
  readonly currentState: IGameState;
  readonly semiGuidedTagContext: ISemiGuidedTagToHitContext;
}): ReturnType<typeof calculateToHit> {
  const {
    attackerId,
    attackerState,
    attackerUnit,
    c3State,
    currentState,
    distance,
    grid,
    isIndirectFire,
    optionalRules,
    rangeBracket,
    semiGuidedTagContext,
    targetPosition,
    targetState,
    targetUnit,
    weapon,
  } = options;

  const attacker = attackerUnit ?? currentState.units[attackerId];
  const minimumRangeApplies =
    attacker && targetUnit
      ? isGroundToGroundGameAttack(attacker, targetUnit)
      : true;
  const effectiveMinRange = strictestApplicableMinimumRange(
    [weapon.minRange],
    distance,
    minimumRangeApplies,
  );
  const groundToAirAltitudeModifier =
    attacker && targetUnit
      ? calculateGroundToAirAltitudeModifier(attacker, targetUnit)
      : null;
  const effectiveAttackerState = groundToAirAltitudeModifier
    ? {
        ...attackerState,
        damageModifiers: combineAttackModifiers(attackerState.damageModifiers, [
          groundToAirAltitudeModifier,
        ]),
      }
    : attackerState;

  const input = {
    attacker: effectiveAttackerState,
    target: targetState,
    rangeBracket,
    range: distance,
    minRange: effectiveMinRange,
    weaponId: weapon.id,
    semiGuidedTagContext,
    rules: currentState.rangedRules,
  };
  if (c3State === undefined || isIndirectFire) return calculateToHit(input);

  const c3TargetingOptions = buildC3TargetingOptions({
    targetId: targetUnit?.id,
    grid,
    combatState: currentState,
    optionalRules,
    targetPosition,
  });
  return calculateToHitWithC3({
    ...input,
    c3Input: {
      attackerEntityId: attackerId,
      targetPosition,
      weaponRangeProfile: weaponRangeProfile(weapon, effectiveMinRange),
      c3State,
      ...(c3TargetingOptions ? { targetingOptions: c3TargetingOptions } : {}),
    },
  });
}
