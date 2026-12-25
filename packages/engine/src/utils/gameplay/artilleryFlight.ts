/**
 * Artillery shells in the air: the shot of the weapon phase, the shells still
 * flying, and the landing after movement. Rules: artillery/RULES.md.
 */
import type {
  IArtilleryFiredPayload,
  IGameEvent,
  IHexAttackDeclaredPayload,
  IHexAttackResolvedPayload,
  IHexCoordinate,
  IHexGrid,
  IUnitGameState,
  IWeaponAttackData,
} from '@/types/gameplay';

import { GameEventType } from '@/types/gameplay';

import type { IHexFireLog } from './hexAttack';

import { isSupportShot, supportCallers } from './artillery/artillerySupport';
import { artilleryWeapon } from './artillery/artilleryWeapons';
import { landingHex } from './artillery/blast';
import { HOMING_TO_HIT, homingTarget } from './artillery/homing';
import {
  adjustedFire,
  numberOnLanding,
  type IShellSpotter,
} from './artillery/indirectFire';
import { resolveSessionCombatLineOfSightContext } from './combatProjection.los';
import { skillsInBattle } from './crewSeats';
import { iNarcHaywireModifier } from './designatorMarkers';
import { d6RollerFromDice, type DiceRoller } from './diceTypes';
import { createEventBase } from './gameEvents/base';
import { appendEvent } from './gameSessionEvents';
import { coordToKey, hexEquals } from './hexMath';
import { isAirborneAerospaceGameUnit } from './indirectFireSpotters';
import { calculateOccupiedLOS } from './lineOfSight.occupied';
import { hasGunneryAptitude, rollSkillCheck } from './naturalAptitude';
import { effectiveSessionGrid } from './sessionTerrain';
import { hasSPA } from './spaModifiers';
import { getUnitOperability } from './unitOperability';

/** A shell in the air. */
export interface IIncomingShell {
  readonly attackerId: string;
  readonly hex: IHexCoordinate;
  readonly shot: IWeaponAttackData;
  readonly firedTurn: number;
  readonly landsTurn: number;
  /** Friends that saw the hex when the gun fired. */
  readonly spotterIds: readonly string[];
}

/** Whether the unit sees the hex and can call the fall of shot. */
function watches(
  log: IHexFireLog,
  grid: IHexGrid,
  unit: IUnitGameState,
  hex: IHexCoordinate,
): boolean {
  return (
    getUnitOperability(unit).canAct &&
    calculateOccupiedLOS(
      resolveSessionCombatLineOfSightContext(log, grid),
      unit.position,
      hex,
      unit.id,
      coordToKey(hex),
      log.currentState.units,
    ).hasLOS
  );
}

/** The units of the shooter's side that see the hex now, the shooter too. */
export function shellSpotterIds(
  log: IHexFireLog,
  grid: IHexGrid,
  attackerId: string,
  hex: IHexCoordinate,
): readonly string[] {
  const { units } = log.currentState;
  const side = units[attackerId]?.side;
  return Object.values(units)
    .filter((unit) => unit.side === side && watches(log, grid, unit, hex))
    .map(({ id }) => id);
}

/**
 * The friend that sees the shell land: one that saw the hex at the shot and
 * still does, a Forward Observer first, then the best gunner
 * (ArtilleryHandlerHelper.java:68-125).
 */
function bestSpotter(
  log: IHexFireLog,
  grid: IHexGrid,
  { hex, spotterIds }: IIncomingShell,
): IShellSpotter | undefined {
  return spotterIds
    .flatMap((id) => log.currentState.units[id] ?? [])
    .filter(
      (unit) =>
        !isAirborneAerospaceGameUnit(unit) &&
        !iNarcHaywireModifier(unit) &&
        watches(log, grid, unit, hex),
    )
    .map((unit): IShellSpotter => {
      const abilities = unit.abilities ?? [];
      const kind = unit.combatState?.kind;
      return {
        gunnery: skillsInBattle(log, unit.id).gunnery ?? 4,
        forwardObserver: hasSPA(abilities, 'forward_observer'),
        commImplant:
          kind !== 'platoon' &&
          kind !== 'squad' &&
          (hasSPA(abilities, 'comm_implant') ||
            hasSPA(abilities, 'boost_comm_implant')),
      };
    })
    .sort(
      (a, b) =>
        Number(b.forwardObserver) - Number(a.forwardObserver) ||
        a.gunnery - b.gunnery,
    )[0];
}

/** Record that the gun fired: heat now, the hex stays the shooter's secret. */
export function launchShell<Log extends IHexFireLog>(
  log: Log,
  attackerId: string,
  shot: IWeaponAttackData,
  landsTurn: number,
): Log {
  const payload: IArtilleryFiredPayload = {
    attackerId,
    weaponId: shot.weaponId,
    weaponName: shot.weaponName,
    heat: shot.heat,
    landsTurn,
  };
  return appendEvent(log, {
    ...createEventBase(
      log.id,
      log.events.length,
      GameEventType.ArtilleryFired,
      log.currentState.turn,
      log.currentState.phase,
      attackerId,
    ),
    payload,
  });
}

/**
 * The shells in the air, in the order they were fired. A log without an
 * enemy's order holds no hex for its shells and lists none of them.
 */
export function incomingShells(
  events: readonly IGameEvent[],
): readonly IIncomingShell[] {
  const flying = new Map<string, IIncomingShell>();
  const orders = new Map<string, Omit<IIncomingShell, 'landsTurn'>>();
  const keyOf = (attackerId: string, weaponId: string, turn: number) =>
    `${turn}:${attackerId}:${weaponId}`;
  for (const { type, turn, payload } of events) {
    if (type === GameEventType.HexAttackDeclared) {
      const order = payload as IHexAttackDeclaredPayload;
      for (const shot of order.weaponAttacks) {
        if (shot.landsTurn === undefined) continue;
        orders.set(keyOf(order.attackerId, shot.weaponId, turn), {
          attackerId: order.attackerId,
          hex: order.hex,
          shot,
          firedTurn: turn,
          spotterIds: order.spotterIds ?? [],
        });
      }
    } else if (type === GameEventType.ArtilleryFired) {
      const { attackerId, weaponId, landsTurn } =
        payload as IArtilleryFiredPayload;
      const key = keyOf(attackerId, weaponId, turn);
      const order = orders.get(key);
      if (!order) continue;
      // A gun that aims elsewhere has left its earlier shells unwatched
      // (TWGameManager.java:10526-10561, 29517-29527).
      for (const [other, shell] of flying)
        if (
          shell.attackerId === attackerId &&
          shell.shot.weaponId === weaponId &&
          !hexEquals(shell.hex, order.hex)
        )
          flying.set(other, { ...shell, spotterIds: [] });
      flying.set(key, { ...order, landsTurn });
    } else if (type === GameEventType.HexAttackResolved) {
      const { attackerId, weaponId, firedTurn } =
        payload as IHexAttackResolvedPayload;
      if (firedTurn !== undefined)
        flying.delete(keyOf(attackerId, weaponId, firedTurn));
    }
  }
  return [...flying.values()];
}

/** One shell comes down: the roll, the drift, and where it lies. */
function landShell<Log extends IHexFireLog>(
  log: Log,
  incoming: IIncomingShell,
  diceRoller: DiceRoller,
  grid: IHexGrid,
): Log {
  const { attackerId, hex, shot, firedTurn } = incoming;
  const shell = artilleryWeapon(shot.weaponId, shot.weaponName);
  const attacker = log.currentState.units[attackerId];
  if (!shell || !attacker) return log;
  const support = isSupportShot(shot);
  const spotter = bestSpotter(log, grid, incoming);
  const { toHitNumber } = numberOnLanding(
    { toHitNumber: shot.toHitNumber ?? 2, modifiers: shot.modifiers ?? [] },
    adjustedFire(
      log.events,
      attackerId,
      hex,
      support ? supportCallers(log.currentState.units, attackerId) : undefined,
    ),
    spotter,
  );
  // The caller's own skills do not help the battery.
  const abilities = support ? [] : (attacker.abilities ?? []);
  const roll = rollSkillCheck(diceRoller, hasGunneryAptitude(abilities)).total;
  const hit = roll >= toHitNumber;
  const landed = landingHex({
    shell,
    hex,
    hit,
    marginOfFailure: Math.max(2, toHitNumber) - roll,
    oblique: hasSPA(abilities, 'oblique_artillery'),
    d6Roller: d6RollerFromDice(diceRoller),
    board: effectiveSessionGrid(log, grid),
  });
  const payload: IHexAttackResolvedPayload = {
    attackerId,
    hex,
    targetKind: 'artillery',
    weaponId: shot.weaponId,
    weaponName: shot.weaponName,
    roll,
    toHitNumber,
    hit,
    damage: shot.damage,
    // Paid in the turn the gun fired.
    heat: 0,
    shotsFired: 0,
    firedTurn,
    ...(spotter && {
      spotter: {
        ...(spotter.forwardObserver && { forwardObserver: true as const }),
        ...(spotter.commImplant && { commImplant: true as const }),
      },
    }),
    ...(shot.round && { round: shot.round }),
    ...(landed && { landed }),
  };
  return appendEvent(log, {
    ...createEventBase(
      log.id,
      log.events.length,
      GameEventType.HexAttackResolved,
      log.currentState.turn,
      log.currentState.phase,
      attackerId,
    ),
    payload,
  });
}

/**
 * A homing round comes down: the roll, and the marked unit it follows. Without
 * a mark near the aimed hex it does nothing at all. The dice are rolled anyway
 * (ArtilleryWeaponDistantHomingHandler.java:90-420).
 */
export function strikeWithHomingRound<Log extends IHexFireLog>(
  log: Log,
  {
    attackerId,
    hex,
    shot,
  }: Pick<IIncomingShell, 'attackerId' | 'hex' | 'shot'>,
  diceRoller: DiceRoller,
  /** The turn it was fired, when that was an earlier one. */
  firedTurn?: number,
): Log {
  const { units, turn, phase } = log.currentState;
  const roll = rollSkillCheck(
    diceRoller,
    hasGunneryAptitude(units[attackerId]?.abilities),
  ).total;
  const { toHitNumber } = HOMING_TO_HIT;
  const target = homingTarget(units, attackerId, hex, shot.homingTargetId);
  const payload: IHexAttackResolvedPayload = {
    attackerId,
    hex,
    targetKind: 'artillery',
    weaponId: shot.weaponId,
    weaponName: shot.weaponName,
    roll,
    toHitNumber,
    hit: !!target && roll >= toHitNumber,
    damage: shot.damage,
    heat: firedTurn === undefined ? shot.heat : 0,
    shotsFired: firedTurn === undefined ? 1 : 0,
    ...(firedTurn !== undefined && { firedTurn }),
    homing: target ? { targetId: target.id } : {},
    ...(target && { landed: hex }),
  };
  return appendEvent(log, {
    ...createEventBase(
      log.id,
      log.events.length,
      GameEventType.HexAttackResolved,
      turn,
      phase,
      attackerId,
    ),
    payload,
  });
}

/** The homing rounds of earlier turns arrive once TAG has marked. */
export function landHomingRounds<Log extends IHexFireLog>(
  log: Log,
  diceRoller: DiceRoller,
): Log {
  return incomingShells(log.events)
    .filter(
      ({ shot, landsTurn }) =>
        shot.homing && landsTurn <= log.currentState.turn,
    )
    .reduce(
      (board, shell) =>
        strikeWithHomingRound(board, shell, diceRoller, shell.firedTurn),
      log,
    );
}

/**
 * Roll for the shells that come down after this turn's movement; without any,
 * nothing rolls. Homing rounds wait for TAG in the weapon phase.
 */
export function landArtillery<Log extends IHexFireLog>(
  log: Log,
  diceRoller: () => DiceRoller,
  grid: IHexGrid | undefined,
): Log {
  if (!grid) return log;
  const { turn } = log.currentState;
  return incomingShells(log.events)
    .filter(({ shot, landsTurn }) => !shot.homing && landsTurn <= turn)
    .reduce((board, shell) => landShell(board, shell, diceRoller(), grid), log);
}
