/**
 * Snow and ice that a hot weapon melts instead of lighting the hex. Rules:
 * hexFire.RULES.md. MegaMek 48fcb2f64a1b TWGameManager.java:11992-12015,
 * :31498-31525.
 */
import type {
  IHexCoordinate,
  IHexGrid,
  ITerrainFeature,
} from '@/types/gameplay';
import type { ICombatLog } from '@/types/gameplay/GameSessionStateTypes';

import { TerrainType } from '@/types/gameplay';

import type { D6Roller } from './diceTypes';

import { isPlasmaCannon, isPlasmaRifle } from './damage/plasmaCannon';
import { isFlamer } from './damage/targetHeat';
import { createTerrainChangedEvent } from './gameEvents';
import { appendEvent } from './gameSessionEvents';
import { firesCanStart, isIgnitable } from './hexFire';
import { coordToKey } from './hexMath';
import { dropThroughIce } from './iceBreak';
import { effectiveSessionGrid } from './sessionTerrain';
import {
  terrainFeaturesFromString,
  terrainStringFromFeatures,
} from './terrainEncoding';

const isFrozen = ({ type }: ITerrainFeature): boolean =>
  type === TerrainType.Snow || type === TerrainType.Ice;

/** Flamers and plasma weapons; other shots light a hex but melt nothing. */
export const isHotGun = (weaponId: string, weaponName: string): boolean =>
  isFlamer(weaponId, weaponName) ||
  isPlasmaRifle(weaponId, weaponName) ||
  isPlasmaCannon(weaponId, weaponName);

function frozenHex(
  log: ICombatLog,
  hex: IHexCoordinate,
  grid: IHexGrid | undefined,
) {
  const tile = effectiveSessionGrid(log, grid)?.hexes.get(coordToKey(hex));
  const features = terrainFeaturesFromString(tile?.terrain ?? '');
  return tile && features.some(isFrozen) ? { tile, features } : undefined;
}

/** Whether a shot could light the hex, the only kind of shot that melts. */
const takesFire = (log: ICombatLog, features: readonly ITerrainFeature[]) =>
  firesCanStart(log.config.optionalRules) && isIgnitable(features);

/**
 * Whether a shot that would light the hex melts its snow or ice: infernos
 * always, a hot gun on 8 or more on 2d6 with snow there and on 10 or more with
 * ice alone. Rolls nothing where there is neither.
 */
export function rollMelting(
  log: ICombatLog,
  hex: IHexCoordinate,
  inferno: boolean,
  d6: D6Roller,
  grid: IHexGrid | undefined,
): boolean {
  const frozen = frozenHex(log, hex, grid);
  if (!frozen || !takesFire(log, frozen.features)) return false;
  const snow = frozen.features.some(({ type }) => type === TerrainType.Snow);
  return inferno || d6() + d6() >= (snow ? 8 : 10);
}

/** The melting that `rollMelting` found, unless the shot left nothing to burn. */
export function meltByShot<Log extends ICombatLog>(
  log: Log,
  hex: IHexCoordinate,
  sourceUnitId: string,
  extras: { readonly d6Roller: D6Roller; readonly grid?: IHexGrid },
): Log {
  const frozen = frozenHex(log, hex, extras.grid);
  return frozen && takesFire(log, frozen.features)
    ? meltHex(log, hex, sourceUnitId, extras)
    : log;
}

/**
 * Take the snow and ice off a hex. What stood on the ice falls in; ground
 * without water turns to mud.
 */
export function meltHex<Log extends ICombatLog>(
  log: Log,
  hex: IHexCoordinate,
  sourceUnitId: string,
  { d6Roller, grid }: { readonly d6Roller: D6Roller; readonly grid?: IHexGrid },
): Log {
  const frozen = frozenHex(log, hex, grid);
  if (!frozen) return log;
  const { tile, features } = frozen;
  const left = features.filter((feature) => !isFrozen(feature));
  const wet = left.some(
    ({ type }) => type === TerrainType.Water || type === TerrainType.Mud,
  );
  const { phase, turn } = log.currentState;
  const melted = appendEvent(
    log,
    createTerrainChangedEvent(log.id, log.events.length, turn, phase, {
      hex: tile.coord,
      terrain: terrainStringFromFeatures(
        wet ? left : [...left, { type: TerrainType.Mud, level: 1 }],
      ),
      elevation: tile.elevation,
      previousTerrain: tile.terrain,
      previousElevation: tile.elevation,
      reason: 'melted',
      sourceUnitId,
    }),
  );
  return features.some(({ type }) => type === TerrainType.Ice)
    ? dropThroughIce(melted, hex, { d6Roller, grid })
    : melted;
}
