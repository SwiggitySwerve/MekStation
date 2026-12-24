/**
 * Resolve the declared fire at hexes: dice, ammunition, heat and terrain. What
 * an artillery shell does where it lands follows in `artillery/blastDamage.ts`.
 * Without such a declaration nothing is rolled or appended.
 */
import type {
  IHexAttackDeclaredPayload,
  IHexAttackResolvedPayload,
  IHexGrid,
  IUnitGameState,
  IWeaponAttackData,
} from '@/types/gameplay';
import type { ICombatLog } from '@/types/gameplay/GameSessionStateTypes';

import { GameEventType, GamePhase } from '@/types/gameplay';
import { entryAt } from '@/utils/indexed';

import { consumeShotAmmo, firesWithoutAmmo } from './ammoTracking';
import { isApolloGuided } from './apolloGuidance';
import { artilleryWeapon } from './artillery/artilleryWeapons';
import { landingHex } from './artillery/blast';
import { artilleryBlastEvents } from './artillery/blastDamage';
import { landArtillery, launchShell } from './artilleryFlight';
import { ammoFeedFault, explodeOnTwo } from './attackRollExplosion';
import { jamOnAttackRoll, recordWeaponJam } from './autocannonJam';
import {
  clusterRackSize,
  missSpendsAmmoAndHeat,
  roundsPerShot,
  weaponClusterModifier,
} from './clusterWeapons';
import { damageAtRange } from './damage/rangeDamage';
import { iNarcRoundDamage } from './designatorMarkers';
import { d6RollerFromDice, type DiceRoller } from './diceTypes';
import { loseChargedPpcOnTwo } from './equipmentSwitch';
import {
  createAmmoConsumedEvent,
  createTerrainChangedEvent,
} from './gameEvents';
import { createEventBase } from './gameEvents/base';
import { resolveMissileClusterDamage } from './gameSessionAttackResolution.ams';
import { appendEvent } from './gameSessionEvents';
import { holdsCharge, ppcHitDamage } from './gameState/switchedEquipmentState';
import { queueHeavyGaussRecoil } from './heavyGaussRecoil';
import { hexShotAmmoFamily } from './hexAttack';
import {
  computeHexTargetTerrainChange,
  hexTargetAllShotsHit,
} from './hexTarget';
import { missileHitModifier } from './missileGuidance';
import { rollSkillCheck, hasGunneryAptitude } from './naturalAptitude';
import { effectiveSessionGrid } from './sessionTerrain';
import { hasSPA } from './spaModifiers';
import { getPilotClusterModifier } from './specialWeaponMechanics';
import { weaponTypeText } from './weaponTypeText';

/**
 * Damage a hit does to the hex: every projectile when all shots hit, else the
 * missiles the cluster roll lands.
 */
function hexShotDamage(input: {
  readonly shot: IWeaponAttackData;
  readonly attacker: IUnitGameState;
  readonly ammoBinId: string | undefined;
  readonly distance: number;
  readonly allShotsHit: boolean;
  readonly diceRoller: DiceRoller;
}): number {
  const { shot, attacker, distance } = input;
  const { weaponId, weaponName, guidance } = shot;
  const damage = iNarcRoundDamage(
    input.ammoBinId,
    ppcHitDamage(
      damageAtRange(weaponName, shot.damage, distance),
      weaponName,
      holdsCharge(attacker.ppcCapacitors?.[weaponId]),
    ),
  );
  if (input.allShotsHit || !clusterRackSize(weaponId, weaponName, distance))
    return damage;
  return (
    resolveMissileClusterDamage({
      range: distance,
      clusterModifier:
        weaponClusterModifier(weaponId, weaponName, distance) +
        missileHitModifier(
          weaponTypeText(weaponId, weaponName),
          {
            hasArtemisIV: guidance === 'artemis-iv',
            hasPrototypeArtemisIV: guidance === 'prototype-artemis-iv',
            hasArtemisV: guidance === 'artemis-v',
            hasApollo: isApolloGuided(attacker, weaponId),
          },
          { ammoBinId: input.ammoBinId },
          getPilotClusterModifier({
            abilities: attacker.abilities,
            designatedClusterWeaponType: attacker.designatedClusterWeaponType,
            weaponId,
            weaponName,
            range: distance,
          }),
        ),
      weaponId,
      weaponName,
      damage,
      diceRoller: input.diceRoller,
    }) ?? damage
  );
}

/** One weapon of one declaration. */
function resolveHexShot<Log extends ICombatLog>(
  start: Log,
  declared: IHexAttackDeclaredPayload,
  shot: IWeaponAttackData,
  diceRoller: DiceRoller,
  grid: IHexGrid | undefined,
): Log {
  const { attackerId, hex, targetKind, range } = declared;
  const { weaponId, weaponName } = shot;
  const { turn } = start.currentState;
  const attacker = entryAt(start.currentState.units, attackerId);
  const ammoState = attacker.ammoState ?? {};
  const drawn = firesWithoutAmmo(ammoState, weaponName, weaponId)
    ? undefined
    : consumeShotAmmo(
        ammoState,
        attackerId,
        hexShotAmmoFamily(weaponId, weaponName, ammoState),
        roundsPerShot(weaponId, weaponName),
        weaponId,
      );
  // The bin was emptied or destroyed after the declaration: nothing fires.
  if (drawn && !drawn.length) return start;
  const spendAmmo = (log: Log): Log =>
    (drawn ?? []).reduce(
      (board, { event }) =>
        appendEvent(
          board,
          createAmmoConsumedEvent(
            board.id,
            board.events.length,
            turn,
            GamePhase.WeaponAttack,
            attackerId,
            event.binId,
            event.weaponType,
            event.roundsConsumed,
            event.roundsRemaining,
          ),
        ),
      log,
    );
  // Its attack roll is made when the shell lands.
  if (shot.landsTurn !== undefined)
    return launchShell(spendAmmo(start), attackerId, shot, shot.landsTurn);

  const roll = rollSkillCheck(
    diceRoller,
    hasGunneryAptitude(attacker.abilities),
  ).total;
  const toHitNumber = shot.toHitNumber ?? 0;
  let hit = roll >= toHitNumber;
  const d6 = d6RollerFromDice(diceRoller);
  let session = recordWeaponJam(
    start,
    attackerId,
    jamOnAttackRoll({ id: weaponId, name: weaponName }, 1, roll, attacker, d6),
  );
  session = queueHeavyGaussRecoil(session, attackerId, weaponName);
  session = loseChargedPpcOnTwo(session, attackerId, weaponId, roll);
  const intact = session;
  session = explodeOnTwo(
    session,
    {
      unitId: attackerId,
      weaponId,
      weaponName,
      mode: undefined,
      attackRoll: roll,
    },
    d6,
  );
  const [fed] = drawn ?? [];
  if (fed) {
    session = ammoFeedFault(
      session,
      {
        unitId: attackerId,
        weaponId,
        weaponName,
        attackRoll: roll,
        binId: fed.event.binId,
        roundsLeft: fed.event.roundsRemaining,
      },
      d6,
    );
  }
  if (session !== intact) hit = false;

  const spends = hit || missSpendsAmmoAndHeat(weaponId, weaponName);
  const shell =
    targetKind === 'artillery' && session === intact
      ? artilleryWeapon(weaponId, weaponName)
      : undefined;
  if (spends) session = spendAmmo(session);
  const board = effectiveSessionGrid(session, grid);
  const landed =
    shell &&
    landingHex({
      shell,
      hex,
      hit,
      // A target number under 2 counts as 2.
      marginOfFailure: Math.max(2, toHitNumber) - roll,
      oblique: hasSPA(attacker.abilities ?? [], 'oblique_artillery'),
      d6Roller: d6,
      board,
    });
  let damage = 0;
  if (shell) damage = shell.damage;
  else if (hit && targetKind !== 'artillery')
    damage = hexShotDamage({
      shot,
      attacker,
      ammoBinId: drawn?.[0]?.event.binId,
      distance: range,
      allShotsHit: hexTargetAllShotsHit(targetKind, range),
      diceRoller,
    });
  session = appendEvent(session, {
    ...createEventBase(
      session.id,
      session.events.length,
      GameEventType.HexAttackResolved,
      turn,
      GamePhase.WeaponAttack,
      attackerId,
    ),
    payload: {
      attackerId,
      hex,
      targetKind,
      weaponId,
      weaponName,
      roll,
      toHitNumber,
      hit,
      damage,
      heat: spends ? shot.heat : 0,
      shotsFired: 1,
      ...(landed && { landed }),
    },
  });
  const change =
    board &&
    targetKind !== 'artillery' &&
    computeHexTargetTerrainChange({
      grid: board,
      hex,
      kind: targetKind,
      damage,
      attackerId,
    });
  return change
    ? appendEvent(
        session,
        createTerrainChangedEvent(
          session.id,
          session.events.length,
          turn,
          GamePhase.WeaponAttack,
          change,
        ),
      )
    : session;
}

/**
 * The artillery shells that landed from event `since` on do their damage, after
 * all fire of the phase so that a unit shoots back before it is hit.
 */
export function resolveLandedShells<Log extends ICombatLog>(
  session: Log,
  since: number,
  diceRoller: DiceRoller,
  grid: IHexGrid | undefined,
): Log {
  const d6Roller = d6RollerFromDice(diceRoller);
  return session.events.slice(since).reduce((board, event) => {
    if (event.type !== GameEventType.HexAttackResolved) return board;
    const { landed, weaponId, weaponName, attackerId } =
      event.payload as IHexAttackResolvedPayload;
    const shell = landed && artilleryWeapon(weaponId, weaponName);
    return shell
      ? artilleryBlastEvents(
          board,
          { shell, center: landed, sourceId: attackerId },
          { d6Roller, grid },
        ).reduce(appendEvent, board)
      : board;
  }, session);
}

/** The indirect shells of this turn come down and do their damage. */
export function resolveIncomingArtillery<Log extends ICombatLog>(
  log: Log,
  diceRoller: () => DiceRoller,
  grid: IHexGrid | undefined,
): Log {
  const since = log.events.length;
  const landed = landArtillery(log, diceRoller, grid);
  return landed === log
    ? log
    : resolveLandedShells(landed, since, diceRoller(), grid);
}

/** Every declaration at a hex this turn that has not been resolved yet. */
export function resolveHexAttacks<Log extends ICombatLog>(
  session: Log,
  diceRoller: DiceRoller,
  grid: IHexGrid | undefined,
): Log {
  const { turn } = session.currentState;
  const thisTurn = session.events.filter((event) => event.turn === turn);
  const resolved = new Set(
    thisTurn
      .filter(
        ({ type, payload }) =>
          type === GameEventType.ArtilleryFired ||
          // A shell of an earlier turn answers no order of this one.
          (type === GameEventType.HexAttackResolved &&
            (payload as IHexAttackResolvedPayload).firedTurn === undefined),
      )
      .map((event) => event.actorId),
  );
  return thisTurn
    .filter(
      (event) =>
        event.type === GameEventType.HexAttackDeclared &&
        !resolved.has(event.actorId),
    )
    .reduce((board, event) => {
      const declared = event.payload as IHexAttackDeclaredPayload;
      return declared.weaponAttacks.reduce(
        (next, shot) => resolveHexShot(next, declared, shot, diceRoller, grid),
        board,
      );
    }, session);
}
