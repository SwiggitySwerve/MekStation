/**
 * Resolve the declared fire at hexes: dice, ammunition, heat and terrain. What
 * an artillery shell does where it lands follows in `artillery/blastDamage.ts`.
 * Without such a declaration nothing is rolled or appended.
 */
import type {
  HexTargetKind,
  IGameEvent,
  IHexAttackDeclaredPayload,
  IHexAttackResolvedPayload,
  IHexGrid,
  IUnitGameState,
  IWeaponAttackData,
} from '@/types/gameplay';
import type { ICombatLog } from '@/types/gameplay/GameSessionStateTypes';

import { GameEventType, GamePhase } from '@/types/gameplay';
import { entryAt } from '@/utils/indexed';

import { isBombing } from './aerospace/bombs';
import { isApolloGuided } from './apolloGuidance';
import { isSupportShot } from './artillery/artillerySupport';
import { artilleryWeapon } from './artillery/artilleryWeapons';
import { landingHex } from './artillery/blast';
import { artilleryBlastEvents } from './artillery/blastDamage';
import { flakAt } from './artillery/flak';
import { HOMING_SPLASH } from './artillery/homing';
import { blastOfShot } from './artillery/rounds';
import {
  landArtillery,
  landHomingRounds,
  launchShell,
  strikeWithHomingRound,
} from './artilleryFlight';
import { ammoFeedFault, explodeOnTwo } from './attackRollExplosion';
import { jamOnAttackRoll, recordWeaponJam } from './autocannonJam';
import { resolveBomb, resolveMicroBomb } from './bombAttack';
import { harmInfantryInBuilding } from './buildingCollapse';
import { burnUnitsInBuilding } from './buildingInfernos';
import { isStrikeId } from './buildingStrikeOrder';
import {
  clusterRackSize,
  missSpendsAmmoAndHeat,
  weaponClusterModifier,
} from './clusterWeapons';
import { plasmaTerrainDamage } from './damage/plasmaCannon';
import { damageAtRange } from './damage/rangeDamage';
import { iNarcRoundDamage } from './designatorMarkers';
import { d6RollerFromDice, type D6Roller, type DiceRoller } from './diceTypes';
import { loseChargedPpcOnTwo } from './equipmentSwitch';
import { struckInGroupsEvents } from './fallOnUnit';
import { calculateFiringArc } from './firingArc';
import { isFoliage } from './foliage';
import { fragmentationHexFactor } from './fragmentation';
import {
  createAmmoConsumedEvent,
  createTerrainChangedEvent,
} from './gameEvents';
import { createEventBase } from './gameEvents/base';
import { resolveMissileClusterDamage } from './gameSessionAttackResolution.ams';
import { appendEvent } from './gameSessionEvents';
import { holdsCharge, ppcHitDamage } from './gameState/switchedEquipmentState';
import { queueHeavyGaussRecoil } from './heavyGaussRecoil';
import { drawHexShotAmmo, drawsInfernos } from './hexAttack';
import {
  ignitionNumber,
  laySmoke,
  lightHex,
  rollAccidentalIgnition,
  rollIgnition,
} from './hexFire';
import { coordToKey } from './hexMath';
import { isHotGun, meltByShot, rollMelting } from './hexMelting';
import {
  computeHexTargetTerrainChange,
  hexTargetAllShotsHit,
  isTargetableBuilding,
} from './hexTarget';
import { dropThroughIce } from './iceBreak';
import { clearMinesByBlast } from './minefields/blastClearing';
import { layMines } from './minefields/scatteredMines';
import { missileHitModifier } from './missileGuidance';
import { rollSkillCheck, hasGunneryAptitude } from './naturalAptitude';
import { effectiveSessionGrid } from './sessionTerrain';
import { smallUnitDamageGroups } from './smallUnitFire';
import { hasSPA } from './spaModifiers';
import { getPilotClusterModifier } from './specialWeaponMechanics';
import { terrainFeaturesFromString } from './terrainEncoding';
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
  const facts = attacker.smallUnitWeaponsById?.[weaponId];
  const plasma =
    facts === undefined
      ? plasmaTerrainDamage(
          { id: weaponId, name: weaponName, damage },
          d6RollerFromDice(input.diceRoller),
        )
      : undefined;
  if (plasma !== undefined) return plasma;
  const small = smallUnitDamageGroups({
    attacker,
    // A hex is no unit: neither a platoon's nor a squad's rules apply to it.
    target: {},
    facts,
    weapon: { id: weaponId, name: weaponName, damage },
    shotsFired: 1,
    clusterRound: false,
    distance,
    everyShotHits: input.allShotsHit,
    d6Roller: d6RollerFromDice(input.diceRoller),
  });
  if (small) return small.reduce((sum, group) => sum + group, 0);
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
          {
            ammoBinId: input.ammoBinId,
            munition: attacker.ammoState?.[input.ammoBinId ?? '']?.munition,
          },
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
  declared: IHexAttackDeclaredPayload & { readonly targetKind: HexTargetKind },
  shot: IWeaponAttackData,
  diceRoller: DiceRoller,
  grid: IHexGrid | undefined,
): Log {
  const { attackerId, hex, targetKind, range } = declared;
  const { weaponId, weaponName } = shot;
  const { turn } = start.currentState;
  const attacker = entryAt(start.currentState.units, attackerId);
  const drawn = isSupportShot(shot)
    ? undefined
    : drawHexShotAmmo(attackerId, attacker, weaponId, weaponName, shot);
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
  if (shot.homing)
    return strikeWithHomingRound(
      spendAmmo(start),
      { attackerId, hex, shot },
      diceRoller,
    );
  if (targetKind === 'micro-bomb')
    return resolveMicroBomb(
      spendAmmo(start),
      { ...declared, targetKind },
      shot,
      diceRoller,
      grid,
    );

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
  const flyer = shot.flakTargetId
    ? start.currentState.units[shot.flakTargetId]
    : undefined;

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
  // A shot to light a hex does it no damage, but infernos do 4 a missile to
  // woods, twice a missile's damage (WeaponHandler.java:1218-1221,
  // TWGameManager.java:7458-7490).
  const inferno = drawsInfernos(attacker, drawn);
  const lights = targetKind === 'ignite';
  let damage = 0;
  if (shell) damage = shot.damage;
  else if (targetKind !== 'artillery' && hit && (!lights || inferno))
    damage =
      hexShotDamage({
        shot,
        attacker,
        ammoBinId: drawn?.[0]?.event.binId,
        distance: range,
        allShotsHit: hexTargetAllShotsHit(
          targetKind,
          range,
          board?.hexes.get(coordToKey(hex)),
        ),
        diceRoller,
      }) *
      (inferno && targetKind !== 'building' ? 2 : 1) *
      fragmentationHexFactor(
        attacker.ammoState?.[drawn?.[0]?.event.binId ?? ''],
        targetKind,
      );
  // A hit meant to light the hex and an inferno start a fire
  // (TWGameManager.java:7458-7490). So may, by accident, a shot to clear a hex
  // with a building in it (WeaponHandler.java:1887-1894); a strafing run clears
  // each of its hexes, wooded or not (FiringDisplay.java:1488-1492). Without
  // woods to clear, that shot rides on the one at the building: both have the
  // same target number.
  const features = terrainFeaturesFromString(
    board?.hexes.get(coordToKey(hex))?.terrain ?? '',
  );
  const clears =
    targetKind === 'woods' ||
    targetKind === 'ice' ||
    (targetKind === 'building' &&
      attacker.combatState?.kind === 'aero' &&
      !features.some(isFoliage));
  const accident = clears && !inferno && features.some(isTargetableBuilding);
  const number =
    hit && (lights || inferno || accident)
      ? ignitionNumber(
          weaponId,
          weaponName,
          inferno,
          attacker.smallUnitWeaponsById?.[weaponId],
        )
      : undefined;
  const melts =
    hit &&
    (inferno || (lights && isHotGun(weaponId, weaponName))) &&
    rollMelting(session, hex, inferno, d6, grid);
  const ignition =
    number === undefined || melts
      ? undefined
      : accident
        ? rollAccidentalIgnition(session, hex, number, 5, d6, grid)
        : rollIgnition(session, hex, number, d6, grid);
  // The shot that lights the hex by accident clears none of it.
  if (accident && ignition?.lit && targetKind !== 'building') damage = 0;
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
      ...(shot.round && { round: shot.round }),
      ...(landed && { landed }),
      ...(flyer && { flak: flakAt(flyer) }),
      ...(ignition?.roll === undefined ? {} : { ignitionRoll: ignition.roll }),
      ...(ignition ? { ignitionNumber: ignition.needed } : {}),
    },
  });
  const change =
    board &&
    targetKind !== 'artillery' &&
    computeHexTargetTerrainChange({
      grid: board,
      hex,
      kind: lights ? 'woods' : targetKind,
      damage,
      attackerId,
    });
  session = change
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
  if (targetKind === 'ice' && change)
    session = dropThroughIce(session, hex, { d6Roller: d6, grid });
  // An attack on the building, not one to light it, reaches the infantry inside
  // (WeaponHandler.java:1897-1922). Infernos burn everyone in the hex.
  if (targetKind === 'building' && damage > 0 && board)
    session = inferno
      ? burnUnitsInBuilding(
          session,
          { hex, attackerId, damage, weaponId, roll, toHitNumber, board },
          d6,
        )
      : harmInfantryInBuilding(
          session,
          { hex, attackerId, damage, weaponId, weaponName, board },
          d6,
        );
  if (melts)
    return meltByShot(session, hex, attackerId, { d6Roller: d6, grid });
  return ignition?.lit ? lightHex(session, hex, attackerId, grid) : session;
}

/**
 * The artillery shells that landed from event `since` on do their damage, after
 * all fire of the phase so that a unit shoots back before it is hit. A shell
 * may clear mines, a homing round never does.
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
    const payload = event.payload as IHexAttackResolvedPayload;
    const { landed, weaponId, weaponName, attackerId } = payload;
    const shell = landed && artilleryWeapon(weaponId, weaponName);
    if (!shell) return board;
    if (payload.round === 'fascam')
      return layMines(board, [landed], {
        density: shell.damage,
        sourceUnitId: attackerId,
        grid,
      });
    if (payload.round === 'smoke')
      return laySmoke(board, landed, attackerId, grid);
    const struck = payload.homing && payload.hit && payload.homing.targetId;
    const direct = struck
      ? homingHitEvents(board, attackerId, struck, payload.damage, {
          d6Roller,
          grid,
        }).reduce(appendEvent, board)
      : board;
    const blasted = artilleryBlastEvents(
      direct,
      {
        shell: payload.homing
          ? HOMING_SPLASH
          : blastOfShot(shell, payload.damage, payload.round),
        center: landed,
        sourceId: attackerId,
        round: payload.round,
        ...(struck && { spares: struck }),
        ...(payload.flak && { flak: payload.flak }),
      },
      { d6Roller, grid },
    ).reduce(appendEvent, direct);
    return payload.homing
      ? blasted
      : clearMinesByBlast(blasted, landed, attackerId, d6Roller);
  }, session);
}

/** The marked unit takes the round in one group, from the side of the gun. */
function homingHitEvents(
  log: ICombatLog,
  sourceId: string,
  targetId: string,
  damage: number,
  options: { readonly d6Roller: D6Roller; readonly grid?: IHexGrid },
): readonly IGameEvent[] {
  const target = entryAt(log.currentState.units, targetId);
  const from = entryAt(log.currentState.units, sourceId).position;
  return struckInGroupsEvents(
    log,
    {
      targetId,
      sourceId,
      groups: [damage],
      arc: calculateFiringArc(from, target.position, target.facing),
      table: 'normal',
      // The gun's own hit, not its blast (AmmoWeaponHandler.java:70).
      hitKind: 'ballistic',
    },
    options,
  );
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

/**
 * Every declaration at a hex this turn that has not been resolved yet, and the
 * homing rounds that arrive. TAG has marked its targets by now.
 */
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
  const fired = thisTurn
    .filter(
      (event) =>
        event.type === GameEventType.HexAttackDeclared &&
        !resolved.has(event.actorId),
    )
    .reduce((board, event) => {
      const declared = event.payload as IHexAttackDeclaredPayload;
      const { targetKind } = declared;
      // A strike waits for the melee phase (resolveBuildingStrikes).
      return declared.weaponAttacks
        .filter(({ weaponId }) => !isStrikeId(weaponId))
        .reduce(
          (next, shot) =>
            isBombing(targetKind)
              ? resolveBomb(
                  next,
                  { ...declared, targetKind },
                  shot,
                  diceRoller,
                  grid,
                )
              : resolveHexShot(
                  next,
                  { ...declared, targetKind },
                  shot,
                  diceRoller,
                  grid,
                ),
          board,
        );
    }, session);
  return landHomingRounds(fired, diceRoller);
}
