import type {
  AimedLocation,
  CalledShot,
} from '@/types/gameplay/CombatLocationTypes';
import type { ICombatLog } from '@/types/gameplay/GameSessionStateTypes';
import type { WeaponFireMode } from '@/types/gameplay/IndirectFireInterfaces';
import type { CriticalSlotManifest } from '@/utils/gameplay/criticalHitResolution/types';

import {
  type FiringArc,
  GameEventType,
  GamePhase,
  type IGameEvent,
  type IGameState,
  type IHexGrid,
  type RangeBracket,
} from '@/types/gameplay';
import { airAttackValue } from '@/utils/gameplay/aerospace/airDamage';
import { findAvailableAmmoBin } from '@/utils/gameplay/ammoTracking';
import { usableAmmo } from '@/utils/gameplay/ammoTracking/usableBins';
import {
  ammoFeedFault,
  explodeOnTwo,
} from '@/utils/gameplay/attackRollExplosion';
import { jamOnAttackRoll, jamSpoilsShot } from '@/utils/gameplay/autocannonJam';
import { roundsPerShot } from '@/utils/gameplay/clusterWeapons';
import { autocannonDamageGroups } from '@/utils/gameplay/clusterWeapons/autocannonFire';
import { plasmaDamageGroups } from '@/utils/gameplay/damage/plasmaCannon';
import { damageAtRange } from '@/utils/gameplay/damage/rangeDamage';
import {
  infernoMissileGroups,
  shotMode,
} from '@/utils/gameplay/damage/targetHeat';
import { firstNemesisHit } from '@/utils/gameplay/designatorMarkers';
import { createIndirectFireSpotterLostEvent } from '@/utils/gameplay/gameEvents';
import {
  holdsCharge,
  ppcHitDamage,
  spendPpcCharge,
} from '@/utils/gameplay/gameState/switchedEquipmentState';
import { mergeHitGroupEvents } from '@/utils/gameplay/hitGroups';
import { missileShotContext } from '@/utils/gameplay/missileGuidance';
import {
  hasGunneryAptitude,
  rollSkillDice,
} from '@/utils/gameplay/naturalAptitude';
import { smallUnitDamageGroups } from '@/utils/gameplay/smallUnitFire';
import {
  appendTaserShocks,
  type ITaserHit,
  rollTaserHit,
} from '@/utils/gameplay/taserHits';
import { isHyperVelocityAutocannon } from '@/utils/gameplay/weaponExplosion';
import { incomingArcOnMount } from '@/utils/gameplay/weaponMountFiringArc';
import { entryAt } from '@/utils/indexed';

import type { IWeapon } from '../../ai/types';
import type { validateLineOfSightForAttack } from './weaponAttackLineOfSight';
import type { buildWeaponAttackModifierPayload } from './weaponAttackModifierPayload';

import { applyRunnerCombatLog } from './runnerUnitFall';
import {
  appendAttackResolvedEvent,
  type createD6Roller,
  createGameEvent,
} from './utils';
import { applyAMSInterceptionResult } from './weaponAttackAMSResolution';
import {
  appendWeaponAttackInvalidEvent,
  isUnavailableWeaponAttackTarget,
} from './weaponAttackContext';
import {
  type getSelectedFiringMode,
  hasAmmoForValidShot,
  markWeaponFiredForHeat,
  resolveAirHit,
  resolveSpecialProjectileHit,
  selectedShotCount,
  shotsFiredThisAttack,
  singleShotWeapon,
} from './weaponAttackFiringModes';
import { bracketToPayloadRange } from './weaponAttackHelpers';
import { resolveWeaponHit } from './weaponAttackHitResolution';
import { consumeWeaponRounds } from './weaponAttackHitResolution.helpers';
import { appendWeaponAttackIndirectFireEvents } from './weaponAttackIndirectFireEvents';
import { recordRunnerJam } from './weaponAttackJams';
import { resolveWeaponAttackMiss } from './weaponAttackMiss';
import { loseChargedPpc } from './weaponAttackOnTwo';
import { applyHeavyGaussRecoilPSR } from './weaponAttackPsrTriggers';
import { withShotsFired } from './weaponAttackShotsFired';

/** One weapon's fire as declared; damage taken since does not change it. */
export interface IDeclaredWeaponShot {
  readonly events: IGameEvent[];
  readonly gameId: string;
  readonly attackerId: string;
  readonly targetId: string;
  readonly weaponId: string;
  readonly baseWeapon: IWeapon;
  readonly selectedMode: ReturnType<typeof getSelectedFiringMode>;
  readonly d6Roller: ReturnType<typeof createD6Roller>;
  readonly indirectFireResolution: ReturnType<
    typeof validateLineOfSightForAttack
  >['indirectFireResolution'];
  readonly targetHex: IGameState['units'][string]['position'];
  readonly indirectFirePenalty: number;
  readonly ammoWeaponType: string;
  readonly declaredAttack: ReturnType<typeof buildWeaponAttackModifierPayload>;
  readonly declaredWeaponModes?: Record<string, string>;
  readonly declaredSelectedAMSWeaponIds?: Record<string, string>;
  readonly rangeBracket: RangeBracket;
  readonly firingArc: FiringArc;
  readonly targetPartialCover: boolean;
  /** An underwater shot at a 'Mech standing in the water. */
  readonly onlyLegs: boolean;
  readonly aimedLocation?: AimedLocation;
  readonly calledShotDirection?: CalledShot;
  readonly damageableCoverProvider: ReturnType<
    typeof validateLineOfSightForAttack
  >['losResult'] extends infer T
    ? T extends { damageableCoverProviders: readonly (infer P)[] }
      ? P | undefined
      : undefined
    : undefined;
  readonly grid: IHexGrid | undefined;
  readonly optionalRules: readonly string[] | undefined;
  readonly getOrSeedManifest: (id: string) => CriticalSlotManifest;
  readonly manifestsByUnit: Map<string, CriticalSlotManifest> | undefined;
  readonly weaponsByUnit: ReadonlyMap<string, readonly IWeapon[]> | undefined;
  readonly selectedAMSWeaponId: string | undefined;
  readonly distance: number;
  /** Rolled early, when anti-missile systems had to choose (assignRunnerAMS). */
  readonly attackRoll?: number;
  /** The same fire at units whose Nemesis pod may take it first, in order. */
  readonly nemesisShots?: readonly IDeclaredWeaponShot[];
}

/** Whether a round is left for the shot; the log says so when none is. */
function hasRoundFor(
  currentState: IGameState,
  shot: IDeclaredWeaponShot,
): boolean {
  const { attackerId, baseWeapon, events, gameId, targetId, weaponId } = shot;
  if (
    hasAmmoForValidShot(
      entryAt(currentState.units, attackerId),
      baseWeapon,
      shot.selectedMode,
    )
  ) {
    return true;
  }
  appendWeaponAttackInvalidEvent({
    events,
    gameId,
    turn: currentState.turn,
    attackerId,
    targetId,
    weaponId,
    reason: 'OutOfAmmo',
  });
  return false;
}

/** Records the declaration. False when the weapon has no round to fire. */
export function declareWeaponAttackShot(
  currentState: IGameState,
  shot: IDeclaredWeaponShot,
): boolean {
  const {
    attackerId,
    declaredAttack,
    declaredSelectedAMSWeaponIds,
    declaredWeaponModes,
    events,
    firingArc,
    gameId,
    targetId,
    weaponId,
  } = shot;
  if (!hasRoundFor(currentState, shot)) return false;

  events.push(
    createGameEvent(
      gameId,
      events.length,
      GameEventType.AttackDeclared,
      currentState.turn,
      GamePhase.WeaponAttack,
      {
        attackerId,
        targetId,
        weapons: [weaponId],
        ...(declaredWeaponModes ? { weaponModes: declaredWeaponModes } : {}),
        ...(declaredSelectedAMSWeaponIds
          ? { selectedAMSWeaponIds: declaredSelectedAMSWeaponIds }
          : {}),
        ...(shot.aimedLocation ? { aimedLocation: shot.aimedLocation } : {}),
        toHitNumber: declaredAttack.toHitNumber,
        modifiers: declaredAttack.modifiers,
        range: bracketToPayloadRange(shot.rangeBracket),
        firingArc,
      },
      attackerId,
    ),
  );

  appendWeaponAttackIndirectFireEvents({
    events,
    gameId,
    turn: currentState.turn,
    attackerId,
    weaponId,
    targetHex: shot.targetHex,
    toHitPenalty: shot.indirectFirePenalty,
    indirectFireResolution: shot.indirectFireResolution,
  });
  return true;
}

/** An indirect shot misses once its spotter is gone; the log names it. */
function hasLostSpotter(
  currentState: IGameState,
  shot: IDeclaredWeaponShot,
): boolean {
  const { attackerId, events, gameId, indirectFireResolution } = shot;
  const spotterId =
    indirectFireResolution?.permitted && indirectFireResolution.isIndirect
      ? indirectFireResolution.spotterId
      : undefined;
  if (!spotterId || !currentState.units[spotterId]?.destroyed) return false;
  events.push(
    createIndirectFireSpotterLostEvent(
      gameId,
      events.length,
      currentState.turn,
      attackerId,
      spotterId,
      shot.weaponId,
      shot.targetHex,
      'los',
      'Spotter destroyed before resolution',
    ),
  );
  return true;
}

/** Resolves a declared shot and records in the log how often it fired. */
export const resolveDeclaredWeaponShot = withShotsFired(resolveShotOnBoard);

/**
 * Resolves a declared shot on the board as it now stands. The shooter may have
 * been destroyed since: weapon fire is simultaneous.
 */
function resolveShotOnBoard(
  state: IGameState,
  shot: IDeclaredWeaponShot,
): IGameState {
  const {
    ammoWeaponType,
    attackerId: unitId,
    baseWeapon,
    d6Roller,
    declaredAttack,
    declaredWeaponModes,
    distance,
    events,
    firingArc,
    gameId,
    getOrSeedManifest,
    grid,
    indirectFireResolution,
    manifestsByUnit,
    optionalRules,
    selectedAMSWeaponId,
    selectedMode,
    targetId,
    targetPartialCover,
    weaponId,
    weaponsByUnit,
  } = shot;
  if (!hasRoundFor(state, shot)) return state;
  // A Nemesis pod may take the missiles before they reach their target.
  const taken = firstNemesisHit(
    (shot.nemesisShots ?? []).map((own) => ({
      own,
      targetId: own.targetId,
      toHitNumber: own.declaredAttack.toHitNumber,
    })),
    {
      destroyed: (id) => state.units[id]?.destroyed !== false,
      roll: () =>
        rollSkillDice(
          d6Roller,
          hasGunneryAptitude(entryAt(state.units, unitId).abilities),
        ),
      miss: ({ own, targetId: missed, toHitNumber }, thrown) =>
        appendAttackResolvedEvent({
          events,
          gameId,
          turn: state.turn,
          payload: {
            attackerId: unitId,
            targetId: missed,
            weaponId,
            roll: thrown.total,
            toHitNumber,
            hit: false,
            damage: 0,
            heat: 0,
            attackerArc: own.firingArc,
          },
          actorId: unitId,
        }),
    },
  );
  if (taken) {
    return resolveShotOnBoard(state, {
      ...taken.shot.own,
      attackRoll: taken.thrown.total,
    });
  }
  let currentState = state;
  const attackerBefore = entryAt(currentState.units, unitId);
  const targetBefore = entryAt(currentState.units, targetId);

  // One attack roll covers every shot (UltraWeaponHandler.java:92-111).
  const attackRoll =
    shot.attackRoll ??
    rollSkillDice(d6Roller, hasGunneryAptitude(attackerBefore.abilities)).total;
  const oneShot = singleShotWeapon(baseWeapon, selectedMode);
  const shotsFired = shotsFiredThisAttack(
    attackerBefore,
    baseWeapon,
    selectedMode,
  );
  // The attack that jams the weapon still resolves: RACHandler.java:72-120
  // marks the jam and carries on with the hit.
  const jam = jamOnAttackRoll(
    baseWeapon,
    shotsFired,
    attackRoll,
    entryAt(currentState.units, unitId),
    d6Roller,
  );
  if (jam)
    currentState = recordRunnerJam(currentState, events, gameId, unitId, jam);
  // Weapons blow up and feeds fail by the same rules as in a player's battle.
  const fault = (
    before: IGameState,
    rule: (log: ICombatLog) => ICombatLog,
  ): IGameState =>
    applyRunnerCombatLog(
      before,
      { events, gameId, manifestsByUnit, optionalRules },
      unitId,
      (log) => rule(log).events.slice(log.events.length),
    );
  const explode = (before: IGameState): IGameState =>
    fault(before, (log) =>
      explodeOnTwo(
        log,
        {
          unitId,
          weaponId,
          weaponName: baseWeapon.name,
          mode: selectedMode?.id as WeaponFireMode | undefined,
          attackRoll,
          jam,
        },
        d6Roller,
      ),
    );
  if (selectedMode?.id === 'Pulse') currentState = explode(currentState);
  const modeShots = selectedShotCount(baseWeapon, selectedMode);

  currentState = applyHeavyGaussRecoilPSR({
    currentState,
    events,
    gameId,
    attackerId: unitId,
    weaponName: baseWeapon.name,
  });

  currentState = loseChargedPpc(currentState, shot, attackRoll);
  const shotWeapon = {
    ...oneShot,
    damage: ppcHitDamage(
      damageAtRange(
        baseWeapon.name,
        oneShot.damage,
        distance,
        baseWeapon.inFlight,
      ),
      baseWeapon.name,
      holdsCharge(currentState.units[unitId]?.ppcCapacitors?.[weaponId]),
      targetBefore,
    ),
  };
  // The charge is spent by the shot it fed, hit or miss.
  currentState = spendPpcCharge(currentState, unitId, weaponId);

  // A fault in the feed takes the shot, whatever the roll had to beat.
  const bin = findAvailableAmmoBin(
    usableAmmo(attackerBefore) ?? {},
    ammoWeaponType,
    baseWeapon.id,
  );
  let feedFailed = false;
  if (bin) {
    const logged = events.length;
    currentState = fault(currentState, (log) =>
      ammoFeedFault(
        log,
        {
          unitId,
          weaponId,
          weaponName: baseWeapon.name,
          attackRoll,
          binId: bin.binId,
          roundsLeft:
            bin.remainingRounds -
            roundsPerShot(weaponId, baseWeapon.name) * shotsFired,
        },
        d6Roller,
      ),
    );
    feedFailed = events.length > logged;
  }

  const spotterLost = hasLostSpotter(currentState, shot);
  const miss = (): IGameState =>
    resolveWeaponAttackMiss({
      currentState,
      events,
      gameId,
      attackerId: unitId,
      targetId,
      weaponId,
      weapon: baseWeapon,
      indirect: indirectFireResolution?.isIndirect === true,
      modeHeat: shotWeapon.heat * modeShots,
      modeShots,
      shotsFired,
      ammoWeaponType,
      attackRoll,
      toHitNumber: declaredAttack.toHitNumber,
      firingArc,
    });
  // A gun that blows up, or a prototype Ultra lost as it jams, fires nothing,
  // whatever the roll had to beat. `explodeOnTwo` destroys it, by the rounds
  // left once this shot's are spent.
  const gunBlows =
    jamSpoilsShot(jam) ||
    (attackRoll === 2 && isHyperVelocityAutocannon(baseWeapon.name));
  if (
    gunBlows ||
    feedFailed ||
    spotterLost ||
    attackRoll < declaredAttack.toHitNumber
  ) {
    currentState = miss();
    return gunBlows ? explode(currentState) : currentState;
  }

  currentState = markWeaponFiredForHeat(
    currentState,
    unitId,
    baseWeapon.id,
    modeShots,
  );
  const targetManifest =
    manifestsByUnit?.get(targetId) ?? targetBefore.criticalSlotManifest;
  const targetStateForAMS =
    targetManifest !== undefined &&
    targetManifest !== targetBefore.criticalSlotManifest
      ? { ...targetBefore, criticalSlotManifest: targetManifest }
      : targetBefore;
  const mode = shotMode(baseWeapon, declaredWeaponModes?.[weaponId], bin);
  const clusterContext = {
    ...missileShotContext(
      currentState,
      unitId,
      targetId,
      attackRoll,
      declaredAttack.toHitNumber,
      bin?.binId,
    ),
    isIndirectFire:
      indirectFireResolution?.permitted === true &&
      indirectFireResolution.isIndirect,
    // An indirect shot of an improved ATM has no lock (CLIATMHandler.java:508).
    ...(indirectFireResolution?.isIndirect === true && {
      streakLockBroken: true,
    }),
    attackRange: distance,
    incomingAttackArc: incomingArcOnMount(
      targetStateForAMS,
      weaponsByUnit
        ?.get(targetId)
        ?.find((weapon) => weapon.id === selectedAMSWeaponId),
      attackerBefore.position,
      firingArc,
    ),
    // No system chosen for this shot means none fires at it.
    targetWeapons:
      selectedAMSWeaponId === undefined
        ? undefined
        : weaponsByUnit?.get(targetId),
    targetAmmoState: targetBefore.ammoState,
    targetState: targetStateForAMS,
    unavailableAMSWeaponIds: targetBefore.weaponsFiredThisTurn,
    selectedAMSWeaponId,
    optionalRules,
  };
  const targetIsPlatoon = targetBefore.combatState?.kind === 'platoon';
  const inAir = airAttackValue(
    {
      weaponId,
      weaponName: baseWeapon.name,
      mode,
      attackValues: baseWeapon.inFlight ? baseWeapon.attackValues : undefined,
      shotsFired,
      clusterRound: selectedMode?.id === 'Cluster',
      bin,
    },
    targetBefore,
    distance,
  );
  const smallUnitGroups = inAir
    ? undefined
    : smallUnitDamageGroups({
        attacker: attackerBefore,
        target: targetBefore,
        facts: attackerBefore.smallUnitWeaponsById?.[weaponId],
        weapon: shotWeapon,
        round: bin,
        shotsFired,
        clusterRound: selectedMode?.id === 'Cluster',
        distance,
        d6Roller,
      });
  const resolvedShot: ReturnType<typeof resolveSpecialProjectileHit> = inAir
    ? resolveAirHit({
        shotWeapon,
        inAir,
        d6Roller,
        clusterContext,
        attackRoll,
        toHitNumber: declaredAttack.toHitNumber,
      })
    : smallUnitGroups
      ? { weapon: shotWeapon, damageGroups: smallUnitGroups }
      : resolveSpecialProjectileHit({
          baseWeapon,
          shotWeapon,
          selectedMode,
          d6Roller,
          clusterContext,
          targetIsPlatoon,
        });

  currentState = applyAMSInterceptionResult({
    currentState,
    events,
    gameId,
    attackerId: unitId,
    targetId,
    incomingWeaponId: weaponId,
    interception: resolvedShot.amsInterception,
    defenderManifest: targetManifest,
  });

  // A burst puts each hit on its own location and spends a round for each. A
  // cluster shot spends one round and splits into groups, and so does a burst
  // from the air, whose other rounds are spent below.
  const isBurst = shotsFired > 1 && !inAir;
  const {
    damageGroups = plasmaDamageGroups(shotWeapon, targetBefore, d6Roller) ?? [
      resolvedShot.weapon.damage,
    ],
  } = resolvedShot;
  const hitDamages =
    isBurst && !smallUnitGroups
      ? autocannonDamageGroups({
          weapon: { ...baseWeapon, damage: resolvedShot.weapon.damage },
          shotsFired,
          clusterRound: false,
          targetIsPlatoon,
          d6Roller,
          clusterContext,
        })
      : smallUnitGroups
        ? damageGroups
        : infernoMissileGroups(
            { weaponId, weaponName: baseWeapon.name, mode },
            damageGroups,
          );
  const firstEvent = events.length;
  let resolvedHits = 0;
  let taser: ITaserHit | undefined;
  fault(currentState, (log) => {
    taser = rollTaserHit(
      log,
      { attackerId: unitId, targetId, weaponId, weaponName: baseWeapon.name },
      d6Roller,
    );
    return log;
  });
  // Later hits stop once the target is gone.
  for (const damage of taser?.takesTrooper ? [0] : hitDamages) {
    const isFirstHit = resolvedHits === 0;
    if (
      !isFirstHit &&
      isUnavailableWeaponAttackTarget(currentState.units[targetId])
    ) {
      break;
    }
    currentState = resolveWeaponHit({
      currentState,
      events,
      gameId,
      unitId,
      targetId,
      weaponId,
      // The first hit reports the heat of the whole attack.
      weapon: {
        ...resolvedShot.weapon,
        damage,
        heat: isFirstHit ? shotWeapon.heat * modeShots : 0,
      },
      ammoWeaponType,
      roundBin: bin ?? undefined,
      ammoSpent: !isBurst && !isFirstHit,
      projectileCount: isBurst ? 1 : resolvedShot.projectileCount,
      mode,
      attackRoll,
      toHitNumber: declaredAttack.toHitNumber,
      firingArc,
      partialCover: targetPartialCover,
      onlyLegs: shot.onlyLegs,
      aimedLocation: shot.aimedLocation,
      calledShotDirection: shot.calledShotDirection,
      damageableCoverProvider: shot.damageableCoverProvider,
      grid,
      hullDown: targetBefore.hullDown ?? false,
      d6Roller,
      optionalRules,
      getOrSeedManifest,
      manifestsByUnit,
      weaponsByUnit,
    });
    resolvedHits += 1;
  }
  if (!isBurst && resolvedHits > 1) {
    const shotEvents = mergeHitGroupEvents(events.splice(firstEvent));
    for (const event of shotEvents)
      events.push(
        createGameEvent(
          event.gameId,
          event.sequence,
          event.type,
          event.turn,
          event.phase,
          event.payload,
          event.actorId,
        ),
      );
  }

  if (taser) {
    const shock = taser;
    const struck = events
      .slice(firstEvent)
      .find(({ type }) => type === GameEventType.AttackResolved);
    currentState = fault(currentState, (log) =>
      appendTaserShocks(log, shock, struck, d6Roller),
    );
  }

  // Every hit of a burst spent its round; spend the shots that missed.
  const unspent = isBurst ? shotsFired - resolvedHits : shotsFired - 1;
  return consumeWeaponRounds(inAir || isBurst ? unspent : 0, {
    currentState,
    events,
    gameId,
    attackerId: unitId,
    weapon: baseWeapon,
    ammoWeaponType,
  });
}
