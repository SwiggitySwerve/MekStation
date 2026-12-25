/**
 * What an artillery blast does to the board: woods, ice, buildings and every
 * unit in it, friend or foe. Rules: RULES.md. MegaMek 48fcb2f64a1b.
 */
import type {
  ArtilleryRound,
  IGameEvent,
  IHex,
  IHexCoordinate,
  IHexGrid,
  ITerrainChangedPayload,
  IUnitGameState,
} from '@/types/gameplay';
import type { ICombatLog } from '@/types/gameplay/GameSessionStateTypes';

import { FiringArc, TerrainType } from '@/types/gameplay';
import { entryAt } from '@/utils/indexed';

import type { IBlastCell } from '../blastShape';
import type { D6Roller } from '../diceTypes';
import type { IShell } from './artilleryWeapons';

import { struckInGroupsEvents } from '../fallOnUnit';
import { calculateFiringArc } from '../firingArc';
import { createTerrainChangedEvent } from '../gameEvents';
import { appendEvent } from '../gameSessionCore';
import { coordToKey, hexEquals } from '../hexMath';
import { computeHexTargetTerrainChange } from '../hexTarget';
import { dropThroughIce } from '../iceBreak';
import { maximumBuildingHeight } from '../lineOfSight.terrain';
import { vehicleMotiveEvents } from '../minefields/vehicleMineEvents';
import { splitPhysicalDamageIntoClusters } from '../physicalAttacks';
import {
  physicalAttackUnitHeight,
  unitAltitudeLevels,
} from '../physicalAttacks/elevation';
import { effectiveSessionGrid } from '../sessionTerrain';
import { terrainFeaturesFromString } from '../terrainEncoding';
import {
  groundedDropShipFootprint,
  groundedDropShipOccupant,
} from '../unitFootprint';
import { getUnitOperability } from '../unitOperability';
import { standingWaterDepth } from '../waterDepth';
import { shellBlast } from './blast';
import { flakBlast, isInFlak, type IFlak } from './flak';
import { flechetteDamage, losesMotiveToFlechettes } from './flechette';

export interface IBlast {
  readonly shell: IShell;
  readonly center: IHexCoordinate;
  /** The unit that fired. */
  readonly sourceId: string;
  /** A unit the blast leaves alone. */
  readonly spares?: string;
  /** The special round that was fired. */
  readonly round?: ArtilleryRound;
  /** The shell bursts in the air and hits only units that fly. */
  readonly flak?: IFlak;
}

/** Levels a unit fills: its feet and its top, water below 0 of the hex. */
function levelsOf(unit: IUnitGameState, hex: IHex): readonly [number, number] {
  const altitude = unitAltitudeLevels(unit);
  const floats =
    unit.combatState?.kind === 'vehicle' ||
    unit.combatState?.kind === 'platoon';
  const feet =
    hex.elevation +
    (altitude || (floats ? 0 : -standingWaterDepth(hex.terrain)));
  return [feet, feet + physicalAttackUnitHeight(unit)];
}

/** Whether the unit is there to be hit; an aircraft in flight is above it all. */
function mayBeStruck(unit: IUnitGameState): boolean {
  return (
    getUnitOperability(unit).onField &&
    !(unit.combatState?.kind === 'aero' && unitAltitudeLevels(unit) > 0)
  );
}

/** Whether the blast hits a unit in this cell's hex. */
function isReached(
  unit: IUnitGameState,
  hex: IHex,
  cell: IBlastCell,
  flak: IFlak | undefined,
): boolean {
  if (flak)
    return getUnitOperability(unit).onField && isInFlak(unit, hex, cell, flak);
  if (!mayBeStruck(unit)) return false;
  const [feet, top] = levelsOf(unit, hex);
  return cell.level >= feet && cell.level <= top;
}

function occupies(unit: IUnitGameState, hex: IHexCoordinate): boolean {
  return groundedDropShipOccupant(unit)
    ? groundedDropShipFootprint(unit.position, unit.facing).some((part) =>
        hexEquals(part, hex),
      )
    : hexEquals(unit.position, hex);
}

const hasThinArmor = (log: ICombatLog, unitId: string): boolean =>
  log.units?.find(({ id }) => id === unitId)?.vehicleInit?.thinArmor === true;

const BLASTED = ['woods', 'ice', 'building'] as const;

/** What one cell of the blast does to `kind` in the hex: woods and ice take double. */
function terrainChange(
  kind: (typeof BLASTED)[number],
  { sourceId }: IBlast,
  cell: IBlastCell,
  hex: IHex,
  grid: IHexGrid,
): ITerrainChangedPayload | undefined {
  const height = maximumBuildingHeight(terrainFeaturesFromString(hex.terrain));
  // The blast below ground meets no basement here.
  const reached =
    kind === 'building'
      ? cell.level >= hex.elevation && cell.level < hex.elevation + height
      : height === 0 && cell.level === hex.elevation;
  return reached
    ? computeHexTargetTerrainChange({
        grid,
        hex: cell.hex,
        kind,
        damage: cell.damage * (kind === 'building' ? cell.toBuilding : 2),
        attackerId: sourceId,
      })
    : undefined;
}

/**
 * Apply a blast to the log and return what it wrote. Every unit takes damage
 * once, from the first cell that reaches it, in 5-point groups from the side
 * of the impact (AreaEffectHelper.java:479-740); buildings shield nobody.
 */
export function artilleryBlastEvents(
  log: ICombatLog,
  blast: IBlast,
  { d6Roller, grid }: { readonly d6Roller: D6Roller; readonly grid?: IHexGrid },
): readonly IGameEvent[] {
  const { shell, center, sourceId, spares, flak, round } = blast;
  const board = effectiveSessionGrid(log, grid);
  const impact = board?.hexes.get(coordToKey(center));
  if (!impact) return [];
  const struck = new Set<string>(spares ? [spares] : []);
  let current = log;
  for (const cell of flak
    ? flakBlast(shell, center, impact, flak)
    : shellBlast(shell, center, impact)) {
    // Flak at an aircraft leaves the ground alone (TWGameManager.java:32114).
    for (const kind of flak?.aircraft ? [] : BLASTED) {
      // TWGameManager.java:32141.
      if (kind === 'building' && round === 'flechette') continue;
      // Read again for each kind: one hex may hold woods and ice.
      const before = effectiveSessionGrid(current, grid);
      const target = before?.hexes.get(coordToKey(cell.hex));
      const change =
        before && target && terrainChange(kind, blast, cell, target, before);
      if (!change) continue;
      const { turn, phase } = current.currentState;
      current = appendEvent(
        current,
        createTerrainChangedEvent(
          current.id,
          current.events.length,
          turn,
          phase,
          change,
        ),
      );
      if (kind === 'ice')
        current = dropThroughIce(current, cell.hex, { d6Roller, grid });
    }
    const now = effectiveSessionGrid(current, grid);
    const hex = now?.hexes.get(coordToKey(cell.hex));
    if (!now || !hex) continue;
    // Only a building shelters a platoon from the bomblets.
    const areaEffect =
      round === 'cluster' &&
      !terrainFeaturesFromString(hex.terrain).some(
        ({ type }) => type === TerrainType.Building,
      )
        ? 'open'
        : 'terrain';
    const { units } = current.currentState;
    for (const id of Object.keys(units)) {
      const unit = entryAt(units, id);
      if (
        struck.has(id) ||
        !occupies(unit, cell.hex) ||
        !isReached(unit, hex, cell, flak)
      )
        continue;
      struck.add(id);
      if (round === 'flechette' && losesMotiveToFlechettes(unit)) {
        const { id: gameId, events: history, units: roster } = current;
        const { turn, phase } = current.currentState;
        current = vehicleMotiveEvents(
          { gameId, turn, phase, history, roster, unit, d6Roller, grid: now },
          0,
        ).reduce(appendEvent, current);
        continue;
      }
      const damage =
        round === 'flechette'
          ? flechetteDamage(
              unit,
              cell.damage,
              cell.damage === shell.damage && hasThinArmor(current, id),
              d6Roller,
            )
          : cell.damage;
      if (!damage) continue;
      current = struckInGroupsEvents(
        current,
        {
          targetId: id,
          sourceId,
          from: center,
          groups:
            unit.combatState?.kind === 'squad'
              ? [damage]
              : splitPhysicalDamageIntoClusters(damage),
          arc: hexEquals(center, unit.position)
            ? FiringArc.Front
            : calculateFiringArc(center, unit.position, unit.facing),
          fromFront: hexEquals(center, unit.position),
          table: 'normal',
          areaEffect,
        },
        { d6Roller, grid: now },
      ).reduce(appendEvent, current);
    }
  }
  return current.events.slice(log.events.length);
}

/** Everyone a blast here would hit and for how much, for the screen and the computer. */
export function unitsInBlast(
  units: Readonly<Record<string, IUnitGameState>>,
  shell: IShell,
  center: IHexCoordinate,
  grid: IHexGrid,
  flak?: IFlak,
): readonly { readonly unitId: string; readonly damage: number }[] {
  const impact = grid.hexes.get(coordToKey(center));
  if (!impact) return [];
  const cells = flak
    ? flakBlast(shell, center, impact, flak)
    : shellBlast(shell, center, impact);
  return Object.values(units).flatMap((unit) => {
    const cell = cells.find((each) => {
      const hex = grid.hexes.get(coordToKey(each.hex));
      return (
        hex && occupies(unit, each.hex) && isReached(unit, hex, each, flak)
      );
    });
    return cell ? [{ unitId: unit.id, damage: cell.damage }] : [];
  });
}
