import {
  type CombatLocation,
  GameEventType,
  type IAttackDeclaredPayload,
  type IGameSession,
  type IHexGrid,
  type IWeaponAttackData,
} from '@/types/gameplay';
import { entryAt, itemAt } from '@/utils/indexed';

import type { ILiveWeaponCandidate } from './attackLegality';
import type { calculateFiringArc } from './firingArc';

import { airAttackValue, attackValueGroups } from './aerospace/airDamage';
import { isInFlight } from './aerospace/flightStatus';
import { isApolloGuided } from './apolloGuidance';
import { isExplicitIndirectWeapon } from './attackResolutionLifecycle';
import { isPopUpMineLauncher } from './battlearmor/popUpMines';
import { shelterSessionBlows } from './buildingShelter';
import {
  clusterRackSize,
  projectileDamageGroups,
  weaponClusterModifier,
} from './clusterWeapons';
import { autocannonDamageGroups } from './clusterWeapons/autocannonFire';
import { humanTroCriticalModifier } from './criticalHitResolution/humanTro';
import { resolveDamage as resolveDamagePipeline } from './damage';
import { plasmaDamageGroups } from './damage/plasmaCannon';
import { damageAtRange } from './damage/rangeDamage';
import {
  popUpMineCriticalModifier,
  weaponHitKind,
} from './damage/specialArmor';
import {
  hitEffect,
  infernoMissileGroups,
  withFlames,
} from './damage/targetHeat';
import { iNarcRoundDamage } from './designatorMarkers';
import { d6RollerFromDice, type D6Roller, type DiceRoller } from './diceTypes';
import { isFragmentationBin } from './fragmentation';
import { createAttackResolvedEvent } from './gameEvents';
import { appendDumpingAmmoExplosions } from './gameSessionAttackResolution.ammoExplosions';
import {
  resolveMissileClusterDamage,
  resolveSelectedAMSCluster,
} from './gameSessionAttackResolution.ams';
import { appendAbsorbedCoverDamage } from './gameSessionAttackResolution.cover';
import {
  emitDamageCriticalEvents,
  emitDamagePsrEvents,
  emitLocationDamageEvents,
  emitPilotAndDestructionEvents,
} from './gameSessionAttackResolution.damageEvents';
import { resolveDesignatorHit } from './gameSessionAttackResolution.designators';
import {
  buildAttackResolvedEdgePayload,
  resolveBattleMechHitLocation,
} from './gameSessionAttackResolution.hitLocation';
import { buildDamageStateFromUnit } from './gameSessionAttackResolutionHelpers';
import { appendEvent } from './gameSessionCore';
import { holdsCharge, ppcHitDamage } from './gameState/switchedEquipmentState';
import { mergeHitGroupEvents } from './hitGroups';
import { missileHitModifier, missileShotContext } from './missileGuidance';
import {
  hasNativeHitTable,
  resolveNativeAttackHitEvents,
} from './nativeAttackHitEvents';
import {
  getPrototypeCriticalHitModifier,
  resolveLowProfileGlancingHit,
} from './quirkModifiers';
import { effectiveSessionGrid } from './sessionTerrain';
import { smallUnitDamageGroups } from './smallUnitFire';
import { getPilotClusterModifier } from './specialWeaponMechanics';
import { appendTaserShocks, rollTaserHit } from './taserHits';
import { isDropShipUnit } from './unitFootprint';
import { sessionCombatState } from './unitRosterTypes';
import { weaponAttackGeometry } from './weaponAttackDistance';
import { weaponTypeText } from './weaponTypeText';

export interface IResolveWeaponHitInput {
  readonly session: IGameSession;
  readonly grid?: IHexGrid;
  readonly payload: IAttackDeclaredPayload;
  readonly attackerId: string;
  readonly targetId: string;
  readonly weaponId: string;
  readonly weaponName: string;
  readonly weaponData: IWeaponAttackData;
  readonly attackRollTotal: number;
  readonly weaponToHitNumber: number;
  /** Shots an Ultra or Rotary autocannon fired; one for any other weapon. */
  readonly shotsFired: number;
  /** An LB-X autocannon fired a cluster round, not a slug. */
  readonly clusterRound: boolean;
  readonly firingArc: ReturnType<typeof calculateFiringArc>;
  readonly arcString: 'front' | 'rear' | 'left' | 'right';
  readonly ammoBinIdForResolved: string | null;
  readonly targetState: IGameSession['currentState']['units'][string];
  readonly turn: number;
  readonly diceRoller: DiceRoller;
  readonly criticalD6Roller?: D6Roller;
  readonly targetRoster?: readonly ILiveWeaponCandidate[];
}

export interface IPreparedWeaponHit {
  readonly weaponData: IWeaponAttackData;
  /** Damage of each group of projectiles; one entry for any other weapon. */
  readonly damageGroups: readonly number[];
  readonly isClusterRack: boolean;
  readonly isIndirectFire: boolean;
}

export function resolveWeaponHit(input: IResolveWeaponHitInput): IGameSession {
  const { session, prepared } = prepareWeaponHit(input);
  return applyWeaponHit({ ...input, session }, prepared);
}

export function prepareWeaponHit(input: IResolveWeaponHitInput): {
  session: IGameSession;
  prepared: IPreparedWeaponHit;
} {
  let currentSession = input.session;
  const { units } = currentSession.currentState;
  const attacker = entryAt(units, input.attackerId);
  const target = entryAt(units, input.targetId);
  const { distance } = weaponAttackGeometry(attacker, target);
  const weaponDamage = iNarcRoundDamage(
    input.ammoBinIdForResolved ?? undefined,
    ppcHitDamage(
      damageAtRange(
        input.weaponName,
        input.weaponData.damage,
        distance,
        isInFlight(attacker),
      ),
      input.weaponName,
      holdsCharge(attacker.ppcCapacitors?.[input.weaponId]),
      target,
    ),
  );
  let resolvedWeaponData: IWeaponAttackData = {
    ...input.weaponData,
    damage: weaponDamage,
  };
  const round = attacker.ammoState?.[input.ammoBinIdForResolved ?? ''];
  const inAir = airAttackValue(
    {
      ...input.weaponData,
      weaponId: input.weaponId,
      weaponName: input.weaponName,
      shotsFired: input.shotsFired,
      clusterRound: input.clusterRound,
      bin: round,
    },
    input.targetState,
    distance,
  );
  if (inAir) return prepareAirHit(input, inAir);
  const smallUnitGroups = smallUnitDamageGroups({
    attacker,
    target: input.targetState,
    round,
    facts: attacker.smallUnitWeaponsById?.[input.weaponId],
    weapon: {
      ...input.weaponData,
      id: input.weaponId,
      name: input.weaponName,
      damage: weaponDamage,
    },
    shotsFired: input.shotsFired,
    clusterRound: input.clusterRound,
    distance,
    d6Roller: d6RollerFromDice(input.diceRoller),
  });
  if (smallUnitGroups) {
    const damage = smallUnitGroups.reduce((sum, group) => sum + group, 0);
    return {
      session: currentSession,
      prepared: {
        weaponData: { ...resolvedWeaponData, damage },
        damageGroups: smallUnitGroups,
        isClusterRack: smallUnitGroups.length > 1,
        isIndirectFire: false,
      },
    };
  }
  const plasmaGroups = plasmaDamageGroups(
    { id: input.weaponId, name: input.weaponName, damage: weaponDamage },
    input.targetState,
    d6RollerFromDice(input.diceRoller),
  );
  if (plasmaGroups) {
    const damage = plasmaGroups.reduce((sum, group) => sum + group, 0);
    return {
      session: currentSession,
      prepared: {
        weaponData: { ...resolvedWeaponData, damage },
        damageGroups: plasmaGroups,
        isClusterRack: false,
        isIndirectFire: false,
      },
    };
  }
  const shotContext = () =>
    missileShotContext(
      currentSession.currentState,
      input.attackerId,
      input.targetId,
      input.attackRollTotal,
      input.weaponToHitNumber,
      input.ammoBinIdForResolved ?? undefined,
    );
  if (input.clusterRound || input.shotsFired > 1) {
    const damageGroups = autocannonDamageGroups({
      weapon: {
        id: input.weaponId,
        name: input.weaponName,
        damage: weaponDamage,
        shortRange: input.weaponData.shortRange ?? 0,
        mediumRange: input.weaponData.mediumRange ?? 0,
      },
      shotsFired: input.shotsFired,
      clusterRound: input.clusterRound,
      targetIsPlatoon: input.targetState.combatState?.kind === 'platoon',
      d6Roller: d6RollerFromDice(input.diceRoller),
      clusterContext: { ...shotContext(), attackRange: distance },
    });
    const damage = damageGroups.reduce((sum, group) => sum + group, 0);
    return {
      session: currentSession,
      prepared: {
        weaponData: { ...resolvedWeaponData, damage },
        damageGroups,
        isClusterRack: true,
        isIndirectFire: false,
      },
    };
  }
  const guidance = input.weaponData.guidance;
  const isIndirectFire = isExplicitIndirectWeapon(
    input.payload,
    input.weaponData,
    input.weaponId,
  );
  const rackSize = clusterRackSize(input.weaponId, input.weaponName, distance);
  const shot = rackSize ? shotContext() : undefined;
  // Only an improved ATM both locks on and fires indirectly; the indirect shot
  // has no lock (CLIATMHandler.java:508-511).
  const streakLockBroken = isIndirectFire || shot?.streakLockBroken;
  const clusterModifier = rackSize
    ? weaponClusterModifier(input.weaponId, input.weaponName, distance) +
      missileHitModifier(
        weaponTypeText(input.weaponId, input.weaponName),
        {
          hasArtemisIV: guidance === 'artemis-iv',
          hasPrototypeArtemisIV: guidance === 'prototype-artemis-iv',
          hasArtemisV: guidance === 'artemis-v',
          hasApollo: isApolloGuided(attacker, input.weaponId),
        },
        {
          ...shot,
          isIndirectFire,
        },
        getPilotClusterModifier({
          abilities: attacker.abilities,
          designatedClusterWeaponType: attacker.designatedClusterWeaponType,
          weaponId: input.weaponId,
          weaponName: input.weaponName,
          range: distance,
          shortRange: input.weaponData.shortRange,
          mediumRange: input.weaponData.mediumRange,
        }),
      )
    : 0;
  const selectedAMSResult = resolveSelectedAMSCluster({
    range: distance,
    clusterModifier,
    streakLockBroken,
    session: currentSession,
    payload: input.payload,
    weaponId: input.weaponId,
    weaponName: input.weaponName,
    damage: weaponDamage,
    attackerId: input.attackerId,
    targetId: input.targetId,
    incomingArc: input.firingArc,
    targetRoster: input.targetRoster,
    diceRoller: input.diceRoller,
  });

  if (selectedAMSResult) {
    currentSession = selectedAMSResult.session;
    resolvedWeaponData = {
      ...input.weaponData,
      damage: selectedAMSResult.damage,
    };
  } else {
    const clusterDamage = resolveMissileClusterDamage({
      range: distance,
      clusterModifier,
      streakLockBroken,
      weaponId: input.weaponId,
      weaponName: input.weaponName,
      damage: weaponDamage,
      diceRoller: input.diceRoller,
    });
    if (clusterDamage !== undefined) {
      resolvedWeaponData = { ...input.weaponData, damage: clusterDamage };
    }
  }

  const { damage } = resolvedWeaponData;
  return {
    session: currentSession,
    prepared: {
      weaponData: resolvedWeaponData,
      damageGroups: selectedAMSResult?.missileDestroyed
        ? []
        : rackSize
          ? infernoMissileGroups(
              resolvedWeaponData,
              projectileDamageGroups({
                weaponId: input.weaponId,
                weaponName: input.weaponName,
                perProjectile: weaponDamage / rackSize,
                landedDamage: damage,
                optionalRules: currentSession.config.optionalRules,
              }),
            )
          : [damage],
      isClusterRack: rackSize !== undefined,
      isIndirectFire,
    },
  };
}

/**
 * A hit for the attack value of a gun in the air. A Low Profile target halves
 * the value itself, and an anti-missile system takes points off it.
 */
function prepareAirHit(
  input: IResolveWeaponHitInput,
  { value, groups }: NonNullable<ReturnType<typeof airAttackValue>>,
): ReturnType<typeof prepareWeaponHit> {
  const { damage } = resolveLowProfileGlancingHit({
    targetQuirks: input.targetState.unitQuirks,
    attackRoll: input.attackRollTotal,
    toHitNumber: input.weaponToHitNumber,
    damage: value,
    projectileResolved: false,
  });
  const engaged = resolveSelectedAMSCluster({
    ...input,
    damage,
    attackValue: true,
    incomingArc: input.firingArc,
  });
  const landed = engaged?.damage ?? damage;
  return {
    session: engaged?.session ?? input.session,
    prepared: {
      weaponData: { ...input.weaponData, damage: landed },
      damageGroups: attackValueGroups(landed, groups),
      isClusterRack: true,
      isIndirectFire: false,
    },
  };
}

/**
 * Lower a hit by what the building around the target takes, and record the
 * building's loss. Undefined when no building shields the target.
 */
function shelterWeaponHit(
  session: IGameSession,
  input: IResolveWeaponHitInput,
  damage: number,
): { session: IGameSession; damage: number } | undefined {
  if (!(damage > 0)) return undefined;
  const sheltered = shelterSessionBlows(
    session,
    input.grid,
    session.currentState.phase,
    {
      targetId: input.targetId,
      attackerId: input.attackerId,
      damages: [damage],
    },
  );
  const [left = damage] = sheltered.damages;
  if (left === damage) return undefined;
  return { damage: left, session: sheltered.session };
}

/**
 * A hit that does nothing: stopped by the building of a unit that does not use
 * 'Mech locations, or by fragmentation missiles on anything but a platoon.
 */
function appendStoppedHit(
  session: IGameSession,
  input: IResolveWeaponHitInput,
  weaponData: IWeaponAttackData,
): IGameSession {
  return appendEvent(
    session,
    createAttackResolvedEvent({
      gameId: session.id,
      sequence: session.events.length,
      turn: input.turn,
      attackerId: input.attackerId,
      targetId: input.targetId,
      weaponId: input.weaponId,
      roll: input.attackRollTotal,
      toHitNumber: input.weaponToHitNumber,
      hit: true,
      damage: 0,
      heat: weaponData.heat,
      attackerArc: input.arcString,
      ammoBinId: input.ammoBinIdForResolved,
    }),
  );
}

/**
 * Apply every group of a hit in turn, each on the target the last one left,
 * then record them as one shot. Dice per group: location, then its criticals.
 * A taser rolls for its shock first and gives it last.
 */
export function applyWeaponHit(
  input: IResolveWeaponHitInput,
  prepared: IPreparedWeaponHit,
): IGameSession {
  const d6 = input.criticalD6Roller ?? d6RollerFromDice(input.diceRoller);
  const taser = rollTaserHit(input.session, input, d6);
  if (!taser) return applyDamageGroups(input, prepared);
  const struck = applyDamageGroups(
    input,
    taser.takesTrooper
      ? {
          ...prepared,
          weaponData: { ...prepared.weaponData, damage: 0 },
          damageGroups: [0],
        }
      : prepared,
  );
  return appendTaserShocks(
    struck,
    taser,
    struck.events
      .slice(input.session.events.length)
      .find(({ type }) => type === GameEventType.AttackResolved),
    d6,
  );
}

function applyDamageGroups(
  input: IResolveWeaponHitInput,
  prepared: IPreparedWeaponHit,
): IGameSession {
  const { damageGroups } = prepared;
  // AMS shot down the only missile: no location, damage or marker.
  if (damageGroups.length === 0)
    return appendEvent(
      input.session,
      createAttackResolvedEvent(
        input.session.id,
        input.session.events.length,
        input.turn,
        input.attackerId,
        input.targetId,
        input.weaponId,
        input.attackRollTotal,
        input.weaponToHitNumber,
        false,
        undefined,
        0,
        input.weaponData.heat,
        input.arcString,
        input.ammoBinIdForResolved,
      ),
    );
  const { ammoState } = entryAt(
    input.session.currentState.units,
    input.attackerId,
  );
  if (
    prepared.weaponData.damage === 0 &&
    isFragmentationBin(ammoState?.[input.ammoBinIdForResolved ?? ''])
  )
    return appendStoppedHit(input.session, input, prepared.weaponData);
  if (damageGroups.length < 2) return applyHitGroup(input, prepared);
  let board = input.session;
  for (const [index, damage] of damageGroups.entries()) {
    const targetState =
      index === 0
        ? input.targetState
        : entryAt(sessionCombatState(board).units, input.targetId);
    if (index > 0 && targetState.destroyed) break;
    board = applyHitGroup(
      { ...input, session: board, targetState },
      { ...prepared, weaponData: { ...prepared.weaponData, damage } },
      index > 0,
    );
  }
  return mergeHitGroupEvents(
    board.events.slice(input.session.events.length),
  ).reduce(appendEvent, input.session);
}

function applyHitGroup(
  input: IResolveWeaponHitInput,
  prepared: IPreparedWeaponHit,
  laterHit = false,
): IGameSession {
  let currentSession = input.session;
  const { isClusterRack, isIndirectFire } = prepared;
  let { weaponData: resolvedWeaponData } = prepared;
  // Cluster racks resolve damage from a projectile count (cluster, Streak, AMS).
  const mine = isPopUpMineLauncher(input.weaponId, input.weaponName);
  const glancing = resolveLowProfileGlancingHit({
    // A mine has no shot that could glance off.
    targetQuirks: mine ? undefined : input.targetState.unitQuirks,
    attackRoll: input.attackRollTotal,
    toHitNumber: input.weaponToHitNumber,
    damage: resolvedWeaponData.damage,
    projectileResolved: isClusterRack,
  });
  const native = hasNativeHitTable(input.targetState);
  if (native)
    resolvedWeaponData = { ...resolvedWeaponData, damage: glancing.damage };
  // A building takes its part of a hit on a unit inside it, before that unit's
  // own damage. The 'Mech path does it once cover has had its say. A mine goes
  // off inside.
  const sheltered =
    native && !mine && resolvedWeaponData.mode !== 'Heat'
      ? shelterWeaponHit(currentSession, input, resolvedWeaponData.damage)
      : undefined;
  if (sheltered) {
    currentSession = sheltered.session;
    if (sheltered.damage === 0)
      return appendStoppedHit(currentSession, input, resolvedWeaponData);
    resolvedWeaponData = { ...resolvedWeaponData, damage: sheltered.damage };
  }
  const nativeEvents = resolveNativeAttackHitEvents({
    gameId: currentSession.id,
    history: currentSession.events,
    turn: input.turn,
    phase: currentSession.currentState.phase,
    roster: currentSession.units,
    attackerId: input.attackerId,
    attackerPosition:
      currentSession.currentState.units[input.attackerId]?.position,
    targetId: input.targetId,
    weaponId: input.weaponId,
    weaponData: resolvedWeaponData,
    attackRollTotal: input.attackRollTotal,
    toHitNumber: input.weaponToHitNumber,
    glancingModifier: glancing.criticalHitModifier,
    laterHit,
    attackDirection: input.arcString,
    ammoBinId: input.ammoBinIdForResolved,
    targetState: input.targetState,
    attackerState: currentSession.currentState.units[input.attackerId],
    grid: effectiveSessionGrid(currentSession, input.grid),
    diceRoller: input.diceRoller,
    // Preserve the draw sequence of established vehicle and aircraft paths.
    d6Roller:
      input.criticalD6Roller ??
      (input.targetState.combatState?.kind === 'proto' ||
      isDropShipUnit(input.targetState)
        ? input.diceRoller.d6
        : undefined) ??
      (() => input.diceRoller().dice[0] ?? 1),
  });
  const designated = resolveDesignatorHit(input, nativeEvents ?? undefined);
  if (designated) return designated;
  if (nativeEvents) return nativeEvents.reduce(appendEvent, currentSession);

  const { hitLocationResult, absorbedByPartialCover } =
    resolveBattleMechHitLocation({
      session: currentSession,
      payload: input.payload,
      targetId: input.targetId,
      weaponData: resolvedWeaponData,
      firingArc: input.firingArc,
      targetState: input.targetState,
      turn: input.turn,
      diceRoller: input.diceRoller,
      criticalD6Roller: input.criticalD6Roller,
    });
  const edgePayload = buildAttackResolvedEdgePayload(hitLocationResult);
  if (absorbedByPartialCover) {
    const absorbed = appendEvent(
      currentSession,
      createAttackResolvedEvent(
        currentSession.id,
        currentSession.events.length,
        input.turn,
        input.attackerId,
        input.targetId,
        input.weaponId,
        input.attackRollTotal,
        input.weaponToHitNumber,
        false,
        undefined,
        undefined,
        input.weaponData.heat,
        input.arcString,
        input.ammoBinIdForResolved,
        edgePayload,
      ),
    );
    // Water takes no damage.
    if (resolvedWeaponData.onlyLegs) return absorbed;
    return appendAbsorbedCoverDamage(
      absorbed,
      input,
      glancing.damage,
      isIndirectFire,
    );
  }
  const location = hitLocationResult.location;
  const shelter =
    mine || resolvedWeaponData.mode === 'Heat'
      ? undefined
      : shelterWeaponHit(currentSession, input, glancing.damage);
  if (shelter) currentSession = shelter.session;
  const { damage, targetHeat } = hitEffect(
    withFlames(
      currentSession.currentState.units[input.attackerId],
      { ...resolvedWeaponData, damage: shelter?.damage ?? glancing.damage },
      glancing.damage,
    ),
    input.targetState,
    location,
    d6RollerFromDice(input.diceRoller),
    currentSession.config.optionalRules,
  );

  currentSession = appendEvent(
    currentSession,
    createAttackResolvedEvent({
      gameId: currentSession.id,
      sequence: currentSession.events.length,
      turn: input.turn,
      attackerId: input.attackerId,
      targetId: input.targetId,
      weaponId: input.weaponId,
      roll: input.attackRollTotal,
      toHitNumber: input.weaponToHitNumber,
      hit: true,
      location,
      damage,
      targetHeat,
      heat: input.weaponData.heat,
      attackerArc: input.arcString,
      ammoBinId: input.ammoBinIdForResolved,
      edge: edgePayload,
    }),
  );

  // The building stopped all of it: nothing is struck, though heat still lands.
  if (shelter?.damage === 0) return currentSession;

  // Before the hit's own damage (TWDamageManager.java:950-960).
  currentSession = appendDumpingAmmoExplosions({
    session: currentSession,
    unitId: input.targetId,
    locations: [location],
    phase: currentSession.currentState.phase,
    d6Roller: () => itemAt(input.diceRoller().dice, 0),
  });

  const preAttackDamageThisPhase =
    currentSession.currentState.units[input.targetId]?.damageThisPhase ?? 0;
  const targetStateForDamage =
    currentSession.currentState.units[input.targetId] ?? input.targetState;
  const buildTargetCriticalEdgeOptions = () => {
    const targetForCritical =
      currentSession.currentState.units[input.targetId] ?? targetStateForDamage;
    return {
      pilotAbilities: targetForCritical.abilities ?? [],
      edgePointsRemaining: targetForCritical.edgePointsRemaining,
      turn: input.turn,
      unitId: input.targetId,
      criticalHitModifier:
        glancing.criticalHitModifier +
        humanTroCriticalModifier(
          currentSession.currentState.units[input.attackerId],
          targetForCritical,
        ) +
        getPrototypeCriticalHitModifier(
          targetForCritical.unitQuirks,
          targetForCritical.unitType,
        ),
      optionalRules: currentSession.config.optionalRules,
      gyroType: targetForCritical.gyroType,
      crewSeats: targetForCritical.crewSeats,
    };
  };
  const damageState = {
    ...buildDamageStateFromUnit(
      targetStateForDamage,
      currentSession.currentState.phase,
      currentSession.currentState.units[input.attackerId]?.position,
    ),
    turn: input.turn,
  };
  const d6Roller = () => itemAt(input.diceRoller().dice, 0);
  const roundBin =
    currentSession.currentState.units[input.attackerId]?.ammoState?.[
      input.ammoBinIdForResolved ?? ''
    ];
  const damageResult = resolveDamagePipeline(
    damageState,
    location as CombatLocation,
    damage,
    d6Roller,
    {
      rollCriticalHits: false,
      hitKind: weaponHitKind(input.weaponId, input.weaponName, roundBin),
      shields: true,
    },
  );

  currentSession = emitLocationDamageEvents({
    session: currentSession,
    damageResult,
    previousDestroyedLocations: damageState.destroyedLocations,
    turn: input.turn,
    targetId: input.targetId,
    d6Roller,
  });
  const criticals = emitDamageCriticalEvents({
    session: currentSession,
    damageResult,
    targetStateForDamage,
    turn: input.turn,
    targetId: input.targetId,
    arcString: input.arcString,
    hitLocationRollTotal: hitLocationResult.roll.total,
    d6Roller,
    buildTargetCriticalEdgeOptions,
    roundBin,
    mineModifier: popUpMineCriticalModifier(
      input.weaponId,
      input.weaponName,
      location,
      targetStateForDamage.armorTypeByLocation,
    ),
  });
  currentSession = emitDamagePsrEvents({
    session: criticals.session,
    damageResult,
    preAttackDamageThisPhase,
    turn: input.turn,
    targetId: input.targetId,
  });
  return emitPilotAndDestructionEvents({
    session: currentSession,
    damageResult: criticals.damageResult,
    turn: input.turn,
    targetId: input.targetId,
  });
}
