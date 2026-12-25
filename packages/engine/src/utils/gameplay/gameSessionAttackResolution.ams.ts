import {
  GameEventType,
  GamePhase,
  type IAMSInterceptionPayload,
  type IAttackDeclaredPayload,
  type IGameEvent,
  type IGameSession,
  type ISelectedAMSWeaponMountData,
} from '@/types/gameplay';
import { usableBins } from '@/utils/gameplay/ammoTracking/usableBins';
import { entryAt, itemAt } from '@/utils/indexed';

import { consumeAmmo, isEnergyWeapon } from './ammoTracking';
import {
  checkReactiveAMSDefenderEligibility,
  countPriorAMSUsesThisTurn,
  getEligibleReactiveAMSMounts,
  hasAlreadyInterceptedIncomingAttack,
  hasAMSAmmoAvailable,
  hasAMSRemainingShotBudget,
  isAMSMount,
  resolveAMSAmmoWeaponType,
  type IReactiveAMSMountCandidate,
} from './amsEligibility';
import {
  assignAMSToMissileHits,
  isAMSInterceptable,
  isSingleMissileWeapon,
  type IIncomingMissileHit,
} from './amsEligibilityAssignment';
import {
  getLiveWeaponLegality,
  type ILiveWeaponCandidate,
} from './attackLegality';
import {
  getDeclaredAttackLifecycle,
  isExplicitIndirectWeapon,
} from './attackResolutionLifecycle';
import {
  clusterRackSize,
  damageForProjectiles,
  isStreakLauncher,
  rollClusterParts,
  countClusterHits,
  missileRackSize,
} from './clusterWeapons';
import { d6RollerFromDice, type DiceRoller } from './diceTypes';
import { calculateFiringArc } from './firingArc';
import {
  createAmmoConsumedEvent,
  createAMSInterceptionEvent,
} from './gameEvents';
import { markedToHitNumber } from './gameSessionAttackResolution.designators';
import { buildWeaponAttackDataMap } from './gameSessionAttackResolutionHelpers';
import { invalidateSameHexAttack } from './gameSessionAttackResolutionValidation';
import { appendEvent } from './gameSessionCore';
import { missileHitModifier } from './missileGuidance';
import { nativeDamageTargetBlockedReason } from './nativeDamageTarget';
import { hasGunneryAptitude, rollSkillCheck } from './naturalAptitude';
import { sessionCombatState } from './unitRosterTypes';
import { weaponAttackGeometry } from './weaponAttackDistance';
import { weaponMountCoversTargetArc } from './weaponMountArcs';
import { incomingArcOnMount, mountAsHeld } from './weaponMountFiringArc';
import { weaponTypeFromMountId, weaponTypeText } from './weaponTypeText';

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
    !getLiveWeaponLegality(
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

  if (
    !weaponMountCoversTargetArc(
      mountAsHeld(
        targetState.armsFlipped,
        targetState.weaponLocationById?.[mount.weaponId],
        mount,
      ),
      incomingArcOnMount(
        targetState,
        mount,
        session.currentState.units[attackerId]?.position,
        incomingArc,
      ),
    )
  ) {
    return { eligible: false };
  }

  const usableAmmo = usableBins(targetState.ammoState, targetState);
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

/** A declaration as it resolves once anti-missile systems have chosen. */
export interface IPhaseAMSDeclaration {
  /** The declaration, naming the systems that engage its weapons. */
  readonly event: IGameEvent;
  /** Attack rolls already made to choose them; resolution uses these. */
  readonly attackRolls: ReadonlyMap<string, ReturnType<DiceRoller>>;
}

/**
 * Rolls, in declaration order, the attack of every missile weapon aimed at a
 * unit with a ready anti-missile system, then lets those systems choose among
 * the hits. A declaration that already names its systems keeps them. The log
 * keeps each declaration as made; the interception events record the choice.
 */
export function assignPhaseAMS(
  session: IGameSession,
  diceRoller: DiceRoller,
  weaponRosters?: ReadonlyMap<string, readonly IReactiveAMSMountCandidate[]>,
): ReadonlyMap<string, IPhaseAMSDeclaration> {
  const { turn } = session.currentState;
  const { units } = sessionCombatState(session);
  const optionalRules = session.config.optionalRules;
  const rolled: {
    event: IGameEvent;
    attackRolls: Map<string, ReturnType<DiceRoller>>;
  }[] = [];
  const hits: IIncomingMissileHit[] = [];

  for (const event of session.events) {
    if (event.type !== GameEventType.AttackDeclared || event.turn !== turn)
      continue;
    const payload = event.payload as IAttackDeclaredPayload;
    const { attackerId, targetId } = payload;
    const attacker = units[attackerId];
    const target = units[targetId];
    if (payload.selectedAMSWeaponIds || !attacker || !target) continue;
    const ready = getEligibleReactiveAMSMounts({
      mounts: weaponRosters?.get(targetId),
      targetState: target,
      optionalRules,
      events: session.events,
      turn,
    });
    if (ready.length === 0) continue;
    const lifecycle = getDeclaredAttackLifecycle(session.events, event);
    if (!lifecycle || lifecycle.wholeAttackRejected) continue;
    const weaponData = buildWeaponAttackDataMap(payload.weaponAttacks);
    // Neither of these rolls any attack.
    if (
      nativeDamageTargetBlockedReason(target) ||
      invalidateSameHexAttack(session, attackerId, targetId, [], undefined)
    )
      continue;
    const attackRolls = new Map<string, ReturnType<DiceRoller>>();
    for (const { weaponId, status } of lifecycle.slots) {
      const weapon = weaponData.get(weaponId);
      if (
        status !== 'pending' ||
        !weapon ||
        !isAMSInterceptable(weaponId, weapon.weaponName)
      )
        continue;
      const roll = rollSkillCheck(
        diceRoller,
        hasGunneryAptitude(attacker.abilities),
      );
      attackRolls.set(weaponId, roll);
      const marked = markedToHitNumber(
        session,
        event,
        weaponId,
        isExplicitIndirectWeapon(payload, weapon, weaponId),
      );
      if (roll.total < (marked ?? weapon.toHitNumber ?? payload.toHitNumber))
        continue;
      hits.push({
        key: `${event.id}|${weaponId}`,
        targetId,
        weaponId,
        weaponName: weapon.weaponName,
        damage: weapon.damage,
        range: weaponAttackGeometry(attacker, target).distance,
        arc: calculateFiringArc(
          attacker.position,
          target.position,
          target.facing,
        ),
        from: attacker.position,
      });
    }
    if (attackRolls.size > 0) rolled.push({ event, attackRolls });
  }

  const assigned = assignAMSToMissileHits({
    hits,
    defender: (id) => ({
      state: entryAt(units, id),
      mounts: weaponRosters?.get(id),
    }),
    optionalRules,
    events: session.events,
    turn,
  });

  return new Map(
    rolled.map(({ event, attackRolls }) => {
      const payload = event.payload as IAttackDeclaredPayload;
      const target = entryAt(units, payload.targetId);
      const mounts: Record<string, ISelectedAMSWeaponMountData> = {};
      for (const weaponId of Array.from(attackRolls.keys())) {
        const mount = assigned.get(`${event.id}|${weaponId}`);
        if (!mount) continue;
        const id = mount.weaponId ?? mount.id ?? '';
        const name = mount.weaponName ?? mount.name ?? '';
        mounts[weaponId] = {
          weaponId: id,
          weaponName: name,
          heat: mount.heat ?? 0,
          ammoWeaponType:
            mount.ammoWeaponType ??
            resolveAMSAmmoWeaponType(
              id,
              name,
              usableBins(target.ammoState, target),
            ),
          mountingArc: mount.mountingArc,
          mountingArcs: mount.mountingArcs,
          vehicleMountLocation:
            mount.vehicleMountLocation as ISelectedAMSWeaponMountData['vehicleMountLocation'],
          amsMultiUse: mount.amsMultiUse,
        };
      }
      const ids = Object.fromEntries(
        Object.entries(mounts).map(([key, mount]) => [key, mount.weaponId]),
      );
      const resolving =
        Object.keys(mounts).length === 0
          ? event
          : {
              ...event,
              payload: {
                ...payload,
                selectedAMSWeaponIds: ids,
                selectedAMSWeaponMounts: mounts,
              },
            };
      return [event.id, { event: resolving, attackRolls }] as const;
    }),
  );
}

export function resolveSelectedAMSCluster(input: {
  readonly clusterModifier?: number;
  readonly streakLockBroken?: boolean;
  readonly session: IGameSession;
  readonly payload: IAttackDeclaredPayload;
  readonly weaponId: string;
  readonly weaponName: string;
  readonly damage: number;
  /** The damage is an attack value of the air, not that of a rack. */
  readonly attackValue?: boolean;
  /** Hexes to the target, for an Extended LRM's minimum range. */
  readonly range?: number;
  readonly attackerId: string;
  readonly targetId: string;
  readonly incomingArc: ReturnType<typeof calculateFiringArc>;
  readonly targetRoster?: readonly ILiveWeaponCandidate[];
  readonly diceRoller: DiceRoller;
}):
  | {
      readonly session: IGameSession;
      readonly damage: number;
      /** The only missile or pod was shot down. */
      readonly missileDestroyed: boolean;
    }
  | undefined {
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
  if (!targetState || !isAMSInterceptable(input.weaponId, input.weaponName)) {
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

  let rackSize = 1;
  let shot: Pick<
    IAMSInterceptionPayload,
    | 'resolution'
    | 'incomingProjectiles'
    | 'projectilesRemaining'
    | 'roll'
    | 'clusterRoll'
    | 'clusterModifier'
    | 'modifiedClusterRoll'
  >;
  if (isSingleMissileWeapon(input.weaponId, input.weaponName)) {
    const roll = d6RollerFromDice(input.diceRoller)();
    // Destroyed on 1-3 (ThunderBoltWeaponHandler.java:190-206,
    // NarcHandler.java:107-127, TWRulesEquipment.checkAMSSingleMissile).
    shot = {
      resolution: 'single-missile',
      incomingProjectiles: 1,
      projectilesRemaining: roll <= 3 ? 0 : 1,
      roll: [roll],
    };
  } else if (input.attackValue) {
    // A point of damage for each pip (MissileWeaponHandler.java:923-931).
    const roll = d6RollerFromDice(input.diceRoller)();
    rackSize = Math.max(1, input.damage);
    shot = {
      resolution: 'attack-value',
      incomingProjectiles: input.damage,
      projectilesRemaining: Math.max(0, input.damage - roll),
      roll: [roll],
    };
  } else {
    const rack = missileRackSize(input.weaponId, input.weaponName, input.range);
    if (rack === undefined) return undefined;
    rackSize = rack;

    // A Streak with a lock rolls no dice against AMS: it counts as an 11, less
    // 4 (StreakHandler.java:114-128).
    const streakClusterRoll =
      !input.streakLockBroken &&
      isStreakLauncher(input.weaponId, input.weaponName);
    const clusterDice: number[] = [];
    const parts = rollClusterParts(rackSize, () => {
      const dice = streakClusterRoll ? [11] : input.diceRoller().dice;
      clusterDice.push(...dice);
      return dice.reduce((sum, die) => sum + die, 0);
    });
    const clusterRoll = itemAt(parts, 0).roll;
    const guidance = streakClusterRoll
      ? 0
      : (input.clusterModifier ??
        missileHitModifier(
          weaponTypeText(input.weaponId, input.weaponName),
          {},
        ));
    // MissileWeaponHandler.java:492-656: -4 on the cluster roll.
    const clusterModifier = -4;
    shot = {
      resolution: 'cluster-table',
      incomingProjectiles: streakClusterRoll
        ? rackSize
        : countClusterHits(parts, guidance),
      projectilesRemaining: countClusterHits(parts, guidance + clusterModifier),
      roll: clusterDice,
      clusterRoll,
      clusterModifier,
      modifiedClusterRoll: Math.max(
        2,
        clusterRoll + guidance + clusterModifier,
      ),
    };
  }
  const { projectilesRemaining } = shot;
  const ammoConsumed = isEnergyWeapon(selectedMount.weaponName) ? 0 : 1;
  let currentSession = input.session;
  let ammoBinId: string | undefined;
  let ammoRemaining: number | undefined;
  const ammoWeaponType =
    selectedMount.ammoWeaponType ??
    weaponTypeFromMountId(selectedMount.weaponId);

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
        ...shot,
        projectilesIntercepted: Math.max(
          0,
          shot.incomingProjectiles - projectilesRemaining,
        ),
        ammoConsumed,
        // Charged to the defender in the heat phase.
        heat: selectedMount.heat,
        ...(ammoBinId !== undefined ? { ammoBinId } : {}),
        ...(ammoRemaining !== undefined ? { ammoRemaining } : {}),
      },
    ),
  );

  return {
    session: currentSession,
    damage: damageForProjectiles(input.damage, rackSize, projectilesRemaining),
    missileDestroyed:
      shot.resolution === 'single-missile' && projectilesRemaining === 0,
  };
}

/**
 * A committed cluster attack with no selected AMS: the cluster roll picks how
 * many projectiles land, and the launcher total becomes the damage of that many
 * projectiles. A Streak with a lock lands every missile on a hit and rolls
 * nothing.
 */
export function resolveMissileClusterDamage(input: {
  readonly clusterModifier?: number;
  readonly streakLockBroken?: boolean;
  readonly weaponId: string;
  readonly weaponName: string;
  readonly damage: number;
  readonly range?: number;
  readonly diceRoller: DiceRoller;
}): number | undefined {
  if (
    !input.streakLockBroken &&
    isStreakLauncher(input.weaponId, input.weaponName)
  )
    return undefined;

  const rackSize = clusterRackSize(
    input.weaponId,
    input.weaponName,
    input.range,
  );
  if (rackSize === undefined) return undefined;

  return damageForProjectiles(
    input.damage,
    rackSize,
    countClusterHits(
      rollClusterParts(rackSize, () => input.diceRoller().total),
      input.clusterModifier ??
        missileHitModifier(
          weaponTypeText(input.weaponId, input.weaponName),
          {},
        ),
    ),
  );
}
