/**
 * Inferno missiles on a building burn the units in its hex. Every unit on the
 * ground floor rolls a die for each missile that hit and is struck on a 5 or 6;
 * a building keeps the share of its class off the conventional infantry inside
 * (InfernoBuildingHexResolver.java, TWGameManager.java:7490-7495, MegaMek
 * 48fcb2f64a1b). Limits: buildingOccupants.RULES.md.
 */
import type { IGameEvent, IHexGrid, IUnitGameState } from '@/types/gameplay';
import type { ICombatLog } from '@/types/gameplay/GameSessionStateTypes';

import {
  floorOf,
  isInside,
  phaseStartTerrain,
  shareReachingInside,
  standingBuildingOf,
} from './buildingShelter';
import {
  DAMAGE_PER_INFERNO_MISSILE,
  hitEffect,
  infernoCasualties,
} from './damage/targetHeat';
import { roll2d6, type D6Roller } from './diceTypes';
import { calculateFiringArc } from './firingArc';
import { createAttackResolvedEvent } from './gameEvents';
import { firingArcToString } from './gameSessionAttackResolutionHelpers';
import { appendEvent } from './gameSessionEvents';
import { coordToKey } from './hexMath';
import { mergeHitGroupEvents } from './hitGroups';
import { determineHitLocation } from './hitLocation';
import { resolveNativeAttackHitEvents } from './nativeAttackHitEvents';
import { getUnitLifecycle } from './unitOperability';

const STRUCK_ON = 5;
const STRUCK_ODDS = 1 / 3;

interface IInfernoHit {
  readonly attackerId: string;
  readonly hex: IUnitGameState['position'];
  /** The points the salvo did to the building. */
  readonly damage: number;
  readonly weaponId: string;
  readonly roll: number;
  readonly toHitNumber: number;
  /** The board before the hit, which may bring the building down. */
  readonly board: IHexGrid;
}

const missilesOf = (damage: number): number =>
  Math.ceil(damage / DAMAGE_PER_INFERNO_MISSILE);

/**
 * The share of the missiles striking `unit` that burn it. A building that a
 * shot of this phase brought down still stands until the phase ends.
 */
function shareOn(
  log: Pick<ICombatLog, 'currentState' | 'events'>,
  { board, hex }: Pick<IInfernoHit, 'board' | 'hex'>,
  unit: IUnitGameState,
): number {
  if (unit.isAirborne || floorOf(unit) !== 0) return 0;
  const { events, currentState } = log;
  const { turn, phase } = currentState;
  const building = standingBuildingOf(
    phaseStartTerrain({ events, turn, phase, board }, hex),
  );
  return unit.combatState?.kind === 'platoon' &&
    building &&
    isInside(unit, building.level)
    ? shareReachingInside(events, hex, building.constructionFactor)
    : 1;
}

/** One salvo on one unit, as a rack with that many missiles would do it. */
function burnUnit(
  log: ICombatLog,
  hit: IInfernoHit,
  unit: IUnitGameState,
  missiles: number,
  d6Roller: D6Roller,
): readonly IGameEvent[] {
  const attacker = log.currentState.units[hit.attackerId];
  const from = attacker?.position ?? unit.position;
  const arc = calculateFiringArc(from, unit.position, unit.facing);
  const shot = {
    // Without the real id, so that nobody reads the size of its rack.
    weaponId: 'inferno-missiles',
    heat: 0,
    mode: 'Heat' as const,
  };
  const { turn } = log.currentState;
  if (!unit.combatState) {
    let targetHeat = 0;
    for (let missile = 0; missile < missiles; missile++)
      targetHeat +=
        hitEffect(
          { ...shot, weaponName: 'SRM 1', damage: DAMAGE_PER_INFERNO_MISSILE },
          unit,
          determineHitLocation(arc, d6Roller, { isTripod: unit.isTripod })
            .location,
          d6Roller,
          log.config?.optionalRules,
        ).targetHeat ?? 0;
    return [
      createAttackResolvedEvent({
        gameId: log.id,
        sequence: log.events.length,
        turn,
        attackerId: hit.attackerId,
        targetId: unit.id,
        weaponId: hit.weaponId,
        roll: hit.roll,
        toHitNumber: hit.toHitNumber,
        hit: true,
        damage: 0,
        targetHeat,
        heat: 0,
        attackerArc: firingArcToString(arc),
        ammoBinId: null,
      }),
    ];
  }
  return (
    resolveNativeAttackHitEvents({
      gameId: log.id,
      history: log.events,
      turn,
      phase: log.currentState.phase,
      roster: log.units,
      attackerId: hit.attackerId,
      attackerPosition: from,
      targetId: unit.id,
      targetState: unit,
      weaponId: hit.weaponId,
      weaponData: {
        ...shot,
        weaponName: `SRM ${missiles}`,
        damage: missiles * DAMAGE_PER_INFERNO_MISSILE,
      },
      attackRollTotal: hit.roll,
      toHitNumber: hit.toHitNumber,
      attackDirection: firingArcToString(arc),
      grid: hit.board,
      diceRoller: () => roll2d6(d6Roller),
      d6Roller,
    }) ?? []
  );
}

/** Burn every unit in the hex of the building that was hit. */
export function burnUnitsInBuilding<Log extends ICombatLog>(
  log: Log,
  hit: IInfernoHit,
  d6Roller: D6Roller,
): Log {
  let next = log;
  const key = coordToKey(hit.hex);
  for (const { id, position } of Object.values(log.currentState.units)) {
    if (coordToKey(position) !== key) continue;
    const unit = next.currentState.units[id];
    if (!unit || getUnitLifecycle(unit).standing.kind !== 'onField') continue;
    const share = shareOn(log, hit, unit);
    if (share <= 0) continue;
    let struck = 0;
    for (let left = missilesOf(hit.damage); left > 0; left--)
      if (d6Roller() >= STRUCK_ON) struck++;
    const missiles = Math.round(struck * share);
    if (missiles === 0) continue;
    if (unit.combatState?.kind !== 'vehicle') {
      next = burnUnit(next, hit, unit, missiles, d6Roller).reduce(
        appendEvent,
        next,
      );
      continue;
    }
    // A vehicle takes them one by one (TWGameManager.java:7638-7657).
    let burned = next;
    for (let left = missiles; left > 0; left--) {
      const vehicle = burned.currentState.units[id];
      if (!vehicle || vehicle.destroyed) break;
      burned = burnUnit(burned, hit, vehicle, 1, d6Roller).reduce(
        appendEvent,
        burned,
      );
    }
    next = mergeHitGroupEvents(burned.events.slice(next.events.length)).reduce(
      appendEvent,
      next,
    );
  }
  return next;
}

/**
 * What such a hit does to infantry on average: troopers of a platoon, or the
 * armor and life of the troopers of a squad.
 */
export function averageBurnInside(
  log: Pick<ICombatLog, 'currentState' | 'events'>,
  hit: Pick<IInfernoHit, 'board' | 'damage' | 'hex'>,
  unit: IUnitGameState,
): number {
  const missiles =
    missilesOf(hit.damage) * STRUCK_ODDS * shareOn(log, hit, unit);
  const combat = unit.combatState;
  if (combat?.kind === 'platoon')
    return Math.min(
      combat.state.survivingTroopers,
      missiles * (infernoCasualties('', 'SRM 1', Infinity) ?? 0),
    );
  if (combat?.kind !== 'squad' || combat.state.fireResistant) return 0;
  const alive = combat.state.troopers.filter((trooper) => trooper.alive);
  const lives = alive.reduce(
    (sum, { armorRemaining }) => sum + armorRemaining + 1,
    0,
  );
  return Math.min(lives, (missiles / 3) * (lives / Math.max(1, alive.length)));
}
