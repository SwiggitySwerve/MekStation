/**
 * What an artillery blast does to the board: woods, buildings and every unit
 * in it, friend or foe. Rules: RULES.md. MegaMek 48fcb2f64a1b.
 */
import type {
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

import type { D6Roller } from '../diceTypes';

import { computeBuildingDamageTerrainChange } from '../damageableCover';
import { struckInGroupsEvents } from '../fallOnUnit';
import { calculateFiringArc } from '../firingArc';
import { createTerrainChangedEvent } from '../gameEvents';
import { appendEvent } from '../gameSessionCore';
import { coordToKey, hexDistance, hexEquals } from '../hexMath';
import { damagedWoodsTerrain } from '../hexTarget';
import { maximumBuildingHeight } from '../lineOfSight.terrain';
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
import { parseWaterDepth } from '../waterDepth';
import { blastRadius, type IArtilleryWeapon } from './artilleryWeapons';
import { blastCells, type IBlastCell } from './blast';

export interface IBlast {
  readonly shell: Pick<IArtilleryWeapon, 'damage' | 'falloff'>;
  readonly center: IHexCoordinate;
  /** The unit that fired. */
  readonly sourceId: string;
  /** A unit the blast leaves alone. */
  readonly spares?: string;
}

/** Levels a unit fills: its feet and its top, water below 0 of the hex. */
function levelsOf(unit: IUnitGameState, hex: IHex): readonly [number, number] {
  const altitude = unitAltitudeLevels(unit);
  const floats =
    unit.combatState?.kind === 'vehicle' ||
    unit.combatState?.kind === 'platoon';
  const feet =
    hex.elevation + (altitude || (floats ? 0 : -parseWaterDepth(hex.terrain)));
  return [feet, feet + physicalAttackUnitHeight(unit)];
}

/** Whether the unit is there to be hit; an aircraft in flight is above it all. */
function mayBeStruck(unit: IUnitGameState): boolean {
  return (
    getUnitOperability(unit).onField &&
    !(unit.combatState?.kind === 'aero' && unitAltitudeLevels(unit) > 0)
  );
}

function occupies(unit: IUnitGameState, hex: IHexCoordinate): boolean {
  return groundedDropShipOccupant(unit)
    ? groundedDropShipFootprint(unit.position, unit.facing).some((part) =>
        hexEquals(part, hex),
      )
    : hexEquals(unit.position, hex);
}

/** Damage to a building: more near the impact (TWGameManager.java:32170-32195). */
function buildingDamage(
  { shell, center }: IBlast,
  cell: IBlastCell,
  impactLevel: number,
): number {
  const away =
    hexDistance(center, cell.hex) + Math.abs(cell.level - impactLevel);
  if (blastRadius(shell) === 0) return cell.damage * (away === 0 ? 2 : 1);
  return cell.damage * (away === 0 ? 3 : away === 1 ? 2 : 1);
}

/** What one cell of the blast does to the hex: woods take double. */
function terrainChange(
  blast: IBlast,
  cell: IBlastCell,
  hex: IHex,
  grid: IHexGrid,
  impactLevel: number,
): ITerrainChangedPayload | undefined {
  const { sourceId } = blast;
  const height = maximumBuildingHeight(terrainFeaturesFromString(hex.terrain));
  if (height > 0) {
    // The blast below ground meets no basement here.
    return cell.level >= hex.elevation && cell.level < hex.elevation + height
      ? computeBuildingDamageTerrainChange({
          grid,
          coord: cell.hex,
          damage: buildingDamage(blast, cell, impactLevel),
          attackerId: sourceId,
        })
      : undefined;
  }
  if (cell.level !== hex.elevation) return undefined;
  const terrain = damagedWoodsTerrain(hex.terrain, cell.damage * 2);
  return terrain === undefined
    ? undefined
    : {
        hex: cell.hex,
        terrain,
        elevation: hex.elevation,
        previousTerrain: hex.terrain,
        previousElevation: hex.elevation,
        reason: 'weapons_fire',
        sourceUnitId: sourceId,
      };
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
  const { shell, center, sourceId, spares } = blast;
  const board = effectiveSessionGrid(log, grid);
  const impact = board?.hexes.get(coordToKey(center));
  if (!impact) return [];
  const enclosed = terrainFeaturesFromString(impact.terrain).some(
    ({ type }) => type === TerrainType.Building || type === TerrainType.Water,
  );
  const struck = new Set<string>(spares ? [spares] : []);
  let current = log;
  for (const cell of blastCells(shell, center, impact.elevation, enclosed)) {
    const now = effectiveSessionGrid(current, grid);
    const hex = now?.hexes.get(coordToKey(cell.hex));
    if (!now || !hex) continue;
    const { turn, phase, units } = current.currentState;
    const change = terrainChange(blast, cell, hex, now, impact.elevation);
    if (change)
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
    for (const id of Object.keys(units)) {
      const unit = entryAt(units, id);
      if (struck.has(id) || !mayBeStruck(unit) || !occupies(unit, cell.hex))
        continue;
      const [feet, top] = levelsOf(unit, hex);
      if (cell.level < feet || cell.level > top) continue;
      struck.add(id);
      current = struckInGroupsEvents(
        current,
        {
          targetId: id,
          sourceId,
          from: center,
          groups:
            unit.combatState?.kind === 'squad'
              ? [cell.damage]
              : splitPhysicalDamageIntoClusters(cell.damage),
          arc: hexEquals(center, unit.position)
            ? FiringArc.Front
            : calculateFiringArc(center, unit.position, unit.facing),
          fromFront: hexEquals(center, unit.position),
          table: 'normal',
          areaEffect: 'terrain',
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
  shell: Pick<IArtilleryWeapon, 'damage' | 'falloff'>,
  center: IHexCoordinate,
  grid: IHexGrid,
): readonly { readonly unitId: string; readonly damage: number }[] {
  const impact = grid.hexes.get(coordToKey(center));
  if (!impact) return [];
  const enclosed = terrainFeaturesFromString(impact.terrain).some(
    ({ type }) => type === TerrainType.Building || type === TerrainType.Water,
  );
  const cells = blastCells(shell, center, impact.elevation, enclosed);
  return Object.values(units).flatMap((unit) => {
    if (!mayBeStruck(unit)) return [];
    const cell = cells.find(({ hex: at, level }) => {
      const hex = grid.hexes.get(coordToKey(at));
      if (!hex || !occupies(unit, at)) return false;
      const [feet, top] = levelsOf(unit, hex);
      return level >= feet && level <= top;
    });
    return cell ? [{ unitId: unit.id, damage: cell.damage }] : [];
  });
}
