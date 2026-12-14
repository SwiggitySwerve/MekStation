import {
  GamePhase,
  IAttackDeclaredPayload,
  IGameSession,
  ISelectedAMSWeaponMountData,
} from '@/types/gameplay';

import type { ILiveWeaponCandidate } from './attackLegality';

import { consumeAmmo, isEnergyWeapon } from './ammoTracking';
import {
  amsMountBaseId,
  checkReactiveAMSDefenderEligibility,
  checkReactiveAMSMountLegality,
  countPriorAMSUsesThisTurn,
  hasAlreadyInterceptedIncomingAttack,
  hasAMSAmmoAvailable,
  hasAMSRemainingShotBudget,
  isAMSMount,
  usableAMSAmmoState,
} from './amsEligibility';
import {
  damageForProjectiles,
  isMissileClusterWeapon,
  isStreakWeapon,
  rollClusterParts,
  countClusterHits,
  missileRackSize,
} from './clusterWeapons';
import { type DiceRoller } from './diceTypes';
import { calculateFiringArc } from './firingArc';
import {
  createAmmoConsumedEvent,
  createAMSInterceptionEvent,
} from './gameEvents';
import { appendEvent } from './gameSessionCore';
import { missileHitModifier } from './missileGuidance';
import { weaponMountCoversTargetArc } from './weaponMountArcs';

function isStreakMissile(weaponId: string, weaponName: string): boolean {
  return isStreakWeapon(amsMountBaseId(weaponId)) || /streak/i.test(weaponName);
}

function canSelectedAMSIntercept(input: {
  readonly session: IGameSession;
  readonly mount: ISelectedAMSWeaponMountData;
  readonly targetState: IGameSession['currentState']['units'][string];
  readonly attackerId: string;
  readonly incomingWeaponId: string;
  readonly incomingArc: ReturnType<typeof calculateFiringArc>;
  readonly targetRoster?: readonly ILiveWeaponCandidate[];
  readonly optionalRules: readonly string[] | undefined;
}): {
  readonly eligible: boolean;
  readonly usableAmmo?: IGameSession['currentState']['units'][string]['ammoState'];
} {
  const {
    attackerId,
    incomingArc,
    incomingWeaponId,
    mount,
    optionalRules,
    session,
    targetState,
  } = input;

  if (!checkReactiveAMSDefenderEligibility(targetState).eligible) {
    return { eligible: false };
  }

  if (!isAMSMount(mount.weaponId, mount.weaponName)) {
    return { eligible: false };
  }

  if (
    !checkReactiveAMSMountLegality(
      { weaponId: mount.weaponId, weaponName: mount.weaponName },
      targetState,
      { roster: input.targetRoster },
    ).legal
  ) {
    return { eligible: false };
  }

  if (
    hasAlreadyInterceptedIncomingAttack({
      events: session.events,
      turn: session.currentState.turn,
      attackerId,
      targetId: targetState.id,
      incomingWeaponId,
    })
  ) {
    return { eligible: false };
  }

  const priorUsesThisTurn = countPriorAMSUsesThisTurn({
    weaponId: mount.weaponId,
    weaponsFiredThisTurn: targetState.weaponsFiredThisTurn,
    events: session.events,
    turn: session.currentState.turn,
    defenderId: targetState.id,
  });
  if (
    !hasAMSRemainingShotBudget({
      mount,
      optionalRules,
      priorUsesThisTurn,
    })
  ) {
    return { eligible: false };
  }

  if (!weaponMountCoversTargetArc(mount, incomingArc)) {
    return { eligible: false };
  }

  const usableAmmo = usableAMSAmmoState(targetState.ammoState, targetState);
  if (
    !hasAMSAmmoAvailable(
      mount.weaponId,
      mount.weaponName,
      usableAmmo,
      mount.ammoWeaponType,
    )
  ) {
    return { eligible: false };
  }

  return { eligible: true, usableAmmo };
}

function diceRollToArray(roll: ReturnType<DiceRoller>): readonly number[] {
  return [...roll.dice];
}

export function resolveSelectedAMSCluster(input: {
  readonly clusterModifier?: number;
  readonly session: IGameSession;
  readonly payload: IAttackDeclaredPayload;
  readonly weaponId: string;
  readonly weaponName: string;
  readonly damage: number;
  readonly attackerId: string;
  readonly targetId: string;
  readonly incomingArc: ReturnType<typeof calculateFiringArc>;
  readonly targetRoster?: readonly ILiveWeaponCandidate[];
  readonly diceRoller: DiceRoller;
}): { readonly session: IGameSession; readonly damage: number } | undefined {
  const selectedAMSWeaponId =
    input.payload.selectedAMSWeaponIds?.[input.weaponId];
  const selectedMount = input.payload.selectedAMSWeaponMounts?.[input.weaponId];
  if (
    selectedAMSWeaponId === undefined ||
    selectedMount === undefined ||
    selectedMount.weaponId !== selectedAMSWeaponId
  ) {
    return undefined;
  }

  const targetState = input.session.currentState.units[input.targetId];
  if (
    !targetState ||
    !isMissileClusterWeapon(input.weaponId, input.weaponName)
  ) {
    return undefined;
  }

  const eligibility = canSelectedAMSIntercept({
    session: input.session,
    mount: selectedMount,
    targetRoster: input.targetRoster,
    targetState,
    attackerId: input.attackerId,
    incomingWeaponId: input.weaponId,
    incomingArc: input.incomingArc,
    optionalRules: input.session.config.optionalRules,
  });
  if (!eligibility.eligible) {
    return undefined;
  }

  const rackSize = missileRackSize(input.weaponId, input.weaponName);
  if (rackSize === undefined) return undefined;

  const streakClusterRoll = isStreakMissile(input.weaponId, input.weaponName);
  const clusterDice: number[] = [];
  const parts = rollClusterParts(rackSize, () => {
    const dice = streakClusterRoll ? [11] : diceRollToArray(input.diceRoller());
    clusterDice.push(...dice);
    return dice.reduce((sum, die) => sum + die, 0);
  });
  const clusterRoll = parts[0].roll;
  const guidance = streakClusterRoll
    ? 0
    : (input.clusterModifier ?? missileHitModifier(input.weaponId, {}));
  const incomingProjectiles = streakClusterRoll
    ? rackSize
    : countClusterHits(parts, guidance);
  const clusterModifier = -4;
  const modifiedClusterRoll = Math.max(
    2,
    clusterRoll + guidance + clusterModifier,
  );
  const projectilesRemaining = countClusterHits(
    parts,
    guidance + clusterModifier,
  );
  const ammoConsumed = isEnergyWeapon(selectedMount.weaponName) ? 0 : 1;
  let currentSession = input.session;
  let ammoBinId: string | undefined;
  let ammoRemaining: number | undefined;
  const ammoWeaponType =
    selectedMount.ammoWeaponType ?? amsMountBaseId(selectedMount.weaponId);

  if (ammoConsumed > 0) {
    const ammoResult = eligibility.usableAmmo
      ? consumeAmmo(eligibility.usableAmmo, input.targetId, ammoWeaponType)
      : null;
    if (!ammoResult) return undefined;

    ammoBinId = ammoResult.event.binId;
    ammoRemaining = ammoResult.event.roundsRemaining;
    currentSession = appendEvent(
      currentSession,
      createAmmoConsumedEvent(
        currentSession.id,
        currentSession.events.length,
        currentSession.currentState.turn,
        GamePhase.WeaponAttack,
        input.targetId,
        ammoResult.event.binId,
        ammoResult.event.weaponType,
        ammoResult.event.roundsConsumed,
        ammoResult.event.roundsRemaining,
      ),
    );
  }

  currentSession = appendEvent(
    currentSession,
    createAMSInterceptionEvent(
      currentSession.id,
      currentSession.events.length,
      currentSession.currentState.turn,
      {
        defenderId: input.targetId,
        targetId: input.targetId,
        attackerId: input.attackerId,
        incomingWeaponId: input.weaponId,
        amsWeaponId: selectedMount.weaponId,
        resolution: 'cluster-table',
        incomingProjectiles,
        projectilesIntercepted: Math.max(
          0,
          incomingProjectiles - projectilesRemaining,
        ),
        projectilesRemaining,
        ammoConsumed,
        roll: clusterDice,
        clusterRoll,
        clusterModifier,
        modifiedClusterRoll,
        ...(ammoBinId !== undefined ? { ammoBinId } : {}),
        ...(ammoRemaining !== undefined ? { ammoRemaining } : {}),
      },
    ),
  );

  return {
    session: currentSession,
    damage: damageForProjectiles(input.damage, rackSize, projectilesRemaining),
  };
}

/**
 * A committed missile attack with no selected AMS: the cluster roll picks how
 * many missiles land, and the launcher total becomes the damage of that many
 * missiles. Streak lands every missile on a hit and rolls nothing.
 */
export function resolveMissileClusterDamage(input: {
  readonly clusterModifier?: number;
  readonly weaponId: string;
  readonly weaponName: string;
  readonly damage: number;
  readonly diceRoller: DiceRoller;
}): number | undefined {
  if (
    !isMissileClusterWeapon(input.weaponId, input.weaponName) ||
    isStreakMissile(input.weaponId, input.weaponName)
  ) {
    return undefined;
  }

  const rackSize = missileRackSize(input.weaponId, input.weaponName);
  if (rackSize === undefined) return undefined;

  return damageForProjectiles(
    input.damage,
    rackSize,
    countClusterHits(
      rollClusterParts(rackSize, () => input.diceRoller().total),
      input.clusterModifier ?? missileHitModifier(input.weaponId, {}),
    ),
  );
}
