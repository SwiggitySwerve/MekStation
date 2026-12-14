/**
 * Live per-mount targeting. The C3 spotter improves a range bracket only
 * on a direct shot. Do not use the best bracket of another weapon.
 * MegaMek 48fcb2f64a1b, Compute.java:1558-1650,2519-2526.
 */
import {
  RangeBracket,
  type IWeaponAttack,
  type IGameSession,
  type IGameState,
  type IUnitGameState,
} from '@/types/gameplay';

import type { CriticalSlotManifest } from './criticalHitResolution/types';
import type { IWeaponRangeProfile } from './range';

import {
  getC3TargetingBenefit,
  hydrateC3NetworkStateFromGameState,
  type IC3NetworkState,
  type IC3TargetingResult,
} from './c3Network';
import { buildC3TargetingOptions } from './combatProjection.conditions';
import { resolveCombatLineOfSightContext } from './combatProjection.los';
import { calculateOccupiedLOS } from './lineOfSight.occupied';
import {
  hasDestroyedProtoSensors,
  protoSensorRangeBlocked,
  protoSensorRangeBlockReason,
} from './protomech/sensorRestrictions';
import { getWeaponRangeBracket, weaponRangeProfile } from './range';
import { recordedSessionGrid } from './sessionTerrain';
import { sessionCombatState } from './unitRosterTypes';

type TargetingOptions = Parameters<typeof buildC3TargetingOptions>[0];

export function c3TargetingForAttack(
  attackerId: string,
  network: IC3NetworkState,
  options: TargetingOptions,
): (profile: IWeaponRangeProfile) => IC3TargetingResult {
  const targetingOptions = buildC3TargetingOptions(options);
  return (profile: IWeaponRangeProfile) =>
    getC3TargetingBenefit(
      attackerId,
      options.targetPosition,
      profile,
      network,
      undefined,
      targetingOptions,
    );
}

interface ISensorRangeOptions extends TargetingOptions {
  readonly attacker: IUnitGameState | undefined;
  readonly combatState: IGameState | undefined | null;
  readonly directLos?: boolean;
  readonly manifestsByUnit?: ReadonlyMap<string, CriticalSlotManifest>;
}

/** Ordinary units need no extra network hydration or LOS work in a map sweep. */
export type SensorRangeCheck = (
  profile: IWeaponRangeProfile,
  distance: number,
  indirect?: boolean,
) => string | undefined;
export function createSensorRangeCheck(
  options: ISensorRangeOptions,
): SensorRangeCheck | undefined {
  const { attacker, combatState } = options;
  if (!attacker || !combatState || !hasDestroyedProtoSensors(attacker))
    return undefined;
  let targeting: ReturnType<typeof c3TargetingForAttack> | null | undefined;
  return (profile, distance, indirect = false) => {
    const bracket = getWeaponRangeBracket(distance, profile);
    if (!protoSensorRangeBlocked(attacker, bracket)) return undefined;
    if (!indirect && targeting === undefined) {
      targeting = directTargeting(options, attacker, combatState);
    }
    return !indirect && targeting?.(profile).benefitApplied
      ? undefined
      : protoSensorRangeBlockReason(bracket);
  };
}

/** Keep a valid mount in a volley even when another mount is too far away. */
export function weaponsAtAttackRange(
  session: IGameSession,
  attacker: IUnitGameState,
  targetId: string,
  targetPosition: TargetingOptions['targetPosition'],
  grid: TargetingOptions['grid'],
  distance: number,
  weapons: readonly IWeaponAttack[],
  indirect = false,
): {
  readonly weaponsInRange: readonly IWeaponAttack[];
  readonly rangeBlockedReason?: string;
} {
  const check = createSensorRangeCheck({
    attacker,
    combatState: sessionCombatState(session),
    grid,
    session,
    targetPosition,
    targetId,
    optionalRules: session.config.optionalRules,
  });
  let rangeBlockedReason: string | undefined;
  const weaponsInRange = weapons.filter((weapon) => {
    const profile = weaponRangeProfile(weapon);
    if (getWeaponRangeBracket(distance, profile) === RangeBracket.OutOfRange)
      return false;
    const blocked = check?.(
      profile,
      distance,
      indirect || weapon.mode === 'Indirect',
    );
    rangeBlockedReason ??= blocked;
    return !blocked;
  });
  return { weaponsInRange, rangeBlockedReason };
}

function directTargeting(
  options: ISensorRangeOptions,
  attacker: IUnitGameState,
  state: IGameState,
) {
  if (options.directLos === false) return null;
  const network =
    state.c3State ??
    hydrateC3NetworkStateFromGameState(state, options.manifestsByUnit);
  if (!network?.networks.length) return null;
  const grid =
    options.grid ?? (options.session && recordedSessionGrid(options.session));
  const losContext =
    options.losContext ??
    (grid && resolveCombatLineOfSightContext({ ...options, grid }));
  if (
    options.directLos === undefined &&
    losContext &&
    !calculateOccupiedLOS(
      losContext,
      attacker.position,
      options.targetPosition,
      attacker.id,
      options.targetId,
      state.units,
    ).hasLOS
  )
    return null;
  return c3TargetingForAttack(attacker.id, network, { ...options, losContext });
}
