/**
 * Units that fall because the roof or bridge under them is gone. Rules and
 * limits: buildingOccupants.RULES.md. MegaMek 48fcb2f64a1b,
 * BuildingCollapseHandler.java:372-478, TWGameManager.java:24785-25174.
 */
import type {
  IHexCoordinate,
  IHexGrid,
  IUnitGameState,
} from '@/types/gameplay';
import type {
  ICombatLog,
  IFallDrop,
} from '@/types/gameplay/GameSessionStateTypes';

import { PSRTrigger } from '@/types/gameplay';
import { SquadMotionType } from '@/types/unit/BaseUnitInterfaces';

import type { D6Roller } from './diceTypes';

import { hitPlatoon, hitTrooper } from './battlearmor/swarmDislodge';
import { floorOf } from './buildingShelter';
import { skillsInBattle } from './crewSeats';
import { fallArc, fallDamageParts } from './fallMechanics';
import { struckInGroupsEvents } from './fallOnUnit';
import { appendUnitDestroyedEvent } from './gameSessionAttackResolutionHelpers';
import { appendEvent } from './gameSessionEvents';
import { staysUpInWater } from './iceBreak';
import { livingTrooperLocations } from './infantry/smallUnitLocations';
import { fallWaterDepth } from './movement/fallDrop';
import { squadAltitude } from './movement/squadFlight';
import { unitSightLevel } from './movement/stacking';
import { splitPhysicalDamageIntoClusters } from './physicalAttacks';
import { effectiveSessionGrid } from './sessionTerrain';
import {
  type IUnitFall,
  pilotingTargetFor,
  unitFallEvents,
  unitMass,
} from './unitFall';

/** Damage of a collapse that makes the pilot's own roll 1 harder (`:462`). */
const HEAVY_COLLAPSE = 20;

/** The fall of a 'Mech whose roof or bridge collapsed, for `unitFallEvents`. */
export function collapseFall(fall: {
  readonly unit: IUnitGameState;
  readonly piloting: number;
  readonly optionalRules: readonly string[] | undefined;
  /** What the collapse itself did to it. */
  readonly damage: number;
  readonly drop: IFallDrop;
  readonly hex: IHexCoordinate;
  /** The board without what collapsed (`:461`). */
  readonly grid: IHexGrid;
  readonly d6Roller: D6Roller;
}): IUnitFall {
  const { unit, piloting, optionalRules, damage, drop, hex, grid } = fall;
  const reason = 'Building collapse';
  const reasonCode = PSRTrigger.BuildingCollapse;
  return {
    unitId: unit.id,
    pilotingTarget: pilotingTargetFor(
      unit,
      piloting,
      {
        entityId: unit.id,
        reason,
        reasonCode,
        additionalModifier: damage >= HEAVY_COLLAPSE ? 1 : 0,
        triggerSource: reasonCode,
      },
      optionalRules,
      { grid, hex },
    ),
    drop,
    d6Roller: fall.d6Roller,
    grid,
    reason,
    reasonCode,
  };
}

/**
 * How high a unit is in the hex of a bridge at level `deck`: a ship is on the
 * water, a flyer at its altitude, and everything else on the bridge, as battles
 * record no other level.
 */
export function levelAtBridge(unit: IUnitGameState, deck: number): number {
  if (unitSightLevel(unit)?.naval) return 0;
  if (
    unit.combatState?.kind === 'vehicle' &&
    unit.combatState.state.altitude !== undefined
  )
    return unit.combatState.state.altitude;
  return floorOf(unit) || squadAltitude(unit) || deck;
}

/** Dice of damage to a platoon for every two levels fallen (`:24966-24976`). */
function platoonDice(log: ICombatLog, unitId: string): number {
  const entry = log.units?.find(({ id }) => id === unitId)?.infantryInit;
  switch (entry?.motionType) {
    case SquadMotionType.MOTORIZED:
      return 2;
    case SquadMotionType.JUMP:
    case SquadMotionType.MECHANIZED:
    case SquadMotionType.WHEELED:
    case SquadMotionType.TRACKED:
    case SquadMotionType.HOVER:
      return 1;
    case SquadMotionType.VTOL:
      return 0;
    default:
      return 3;
  }
}

/**
 * A unit on a bridge that is gone falls to the ground or into the water below.
 * Water takes what cannot float or swim, except 'Mechs and ProtoMechs.
 * Vehicles and infantry take nothing from less than two levels.
 */
export function fallWithBridge<Log extends ICombatLog>(
  log: Log,
  unitId: string,
  fall: {
    readonly hex: IHexCoordinate;
    /** The level of the bridge above the hex or its water. */
    readonly height: number;
    readonly damage: number;
  },
  {
    d6Roller,
    ...on
  }: { readonly d6Roller: D6Roller; readonly grid?: IHexGrid },
): Log {
  const unit = log.currentState.units[unitId];
  const grid = effectiveSessionGrid(log, on.grid);
  if (!unit || unit.destroyed || unit.isAirborne || !grid) return log;
  const { hex, height, damage } = fall;
  const waterDepth = fallWaterDepth(grid, hex);
  const drop = { height: height + waterDepth, waterDepth };
  const combat = unit.combatState;
  if (!combat)
    return unitFallEvents(
      log,
      collapseFall({
        unit,
        piloting: skillsInBattle(log, unitId).piloting ?? 5,
        optionalRules: log.config.optionalRules,
        damage,
        drop,
        hex,
        grid,
        d6Roller,
      }),
    ).reduce(appendEvent, log);
  // A squad on another unit goes down with it.
  if (
    (combat.kind === 'squad' || combat.kind === 'platoon') &&
    combat.state.swarmingUnitId
  )
    return log;
  if (waterDepth > 0 && combat.kind !== 'proto' && !staysUpInWater(unit)) {
    const { phase, turn } = log.currentState;
    return appendUnitDestroyedEvent(log, {
      turn,
      phase,
      unitId,
      cause: 'damage',
    });
  }
  if (combat.kind !== 'proto' && height < 2) return log;
  const points = Math.ceil(height / 2);
  if (combat.kind === 'platoon') {
    let dice = 0;
    for (let left = platoonDice(log, unitId); left > 0; left--)
      dice += d6Roller();
    return hitPlatoon(log, unitId, points * dice);
  }
  if (combat.kind === 'squad')
    return livingTrooperLocations(unit.structure).reduce(
      (next, [location]) => hitTrooper(next, unitId, location, points),
      log,
    );
  const { surface, bottom } = fallDamageParts(
    unitMass(unit, log.units),
    drop,
    log.config.environmentalConditions?.gravity,
  );
  const arc = fallArc(d6Roller());
  return struckInGroupsEvents(
    log,
    {
      targetId: unitId,
      sourceId: unitId,
      groups: [surface, bottom].flatMap(splitPhysicalDamageIntoClusters),
      arc,
      table: 'normal',
    },
    { d6Roller, grid },
  ).reduce(appendEvent, log);
}
