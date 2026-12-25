/**
 * Low-level occupied Line of Sight context owner shared across authoritative
 * visibility (`visibility.ts`) and direct/spotter combat projection
 * (`combatProjection.los.ts`).
 *
 * Pinned MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587`
 * (`config/reference-policy/derivation.json` `goalPins.megamek`):
 * - `megamek/src/megamek/common/LosEffects.java:1490,1536-1548,1578-1587,2050-2060`
 *   (grounded DropShips block intervening LOS as 10-level tall buildings;
 *   endpoint hexes ignored; airborne/spaceborne/destroyed excluded)
 * - `megamek/src/megamek/common/LosEffects.java:878,918,1569,1579,1975`
 *   (`ADVANCED_COMBAT_TAC_OPS_LOS1` vs standard TW non-diagram LOS)
 * - `megamek/src/megamek/server/totalWarfare/TWGameManager.java:25882-25885`,
 *   `megamek/src/megamek/server/ServerHelper.java:401-407`
 *   (authoritative visibility delegates to `LosEffects.calculateLOS`)
 */

import type {
  IGameUnit,
  IUnitGameState,
} from '@/types/gameplay/GameSessionInterfaces';
import type {
  IHex,
  IHexGrid,
  IHexCoordinate,
} from '@/types/gameplay/HexGridInterfaces';

import type { IUnitSightLevel } from './lineOfSight.types';

import { resolveDropshipIsSpheroid } from './aerospace/groundedDropshipHit';
import { isAirborneGameUnit } from './groundToGround';
import { coordToKey } from './hexMath';
import {
  calculateLOS,
  type ILOSResult,
  lineOfSightOptionsFromOptionalRules,
  type ILOSCalculationOptions,
  type ILOSUnitOccupantState,
} from './lineOfSight';
import { unitSightLevel } from './movement/stacking';
import {
  groundedDropShipFootprint,
  groundedDropShipOccupant,
} from './unitFootprint';
export { isUnitActiveOnMap, unitToLosOccupantState } from './unitFootprint';
import { unitUsesMekCover } from './terrainCover';

const EMPTY_CLEAR_GRID: IHexGrid = {
  config: { radius: 0 },
  hexes: new Map(),
};

export interface IOccupiedLineOfSightContext {
  readonly grid: IHexGrid;
  readonly losOptions: ILOSCalculationOptions;
}

interface IOccupiedLineOfSightContextInput {
  readonly grid?: IHexGrid | null;
  readonly units?: Readonly<Record<string, IUnitGameState>> | null;
  readonly rosterUnits?: readonly Pick<IGameUnit, 'id' | 'unitType'>[];
  readonly optionalRules?: readonly string[];
}

/**
 * Live O(1)-lookup read-only hex-map overlay that projects active grounded
 * DropShips onto every hex of their seven-hex footprint and masks stale
 * `occupantId` markers on all other hexes without cloning or scanning the
 * base map (`O(U + 7D)` construction). `occupantId` shows the first ship in a
 * shared hex; `losOptions.occupantIdsByHex` lists them all.
 */
class OccupiedLosHexMap extends Map<string, IHex> {
  private readonly base: ReadonlyMap<string, IHex>;
  private readonly dropShipIdsByCoordKey: ReadonlyMap<
    string,
    readonly string[]
  >;

  constructor(
    base: ReadonlyMap<string, IHex>,
    dropShipIdsByCoordKey: ReadonlyMap<string, readonly string[]>,
  ) {
    super();
    this.base = base;
    this.dropShipIdsByCoordKey = dropShipIdsByCoordKey;
  }

  private overlayHex(key: string, baseHex: IHex): IHex {
    const dropShipId = this.dropShipIdsByCoordKey.get(key)?.[0];
    if (dropShipId !== undefined) {
      return baseHex.occupantId === dropShipId
        ? baseHex
        : { ...baseHex, occupantId: dropShipId };
    }
    return baseHex.occupantId !== null
      ? { ...baseHex, occupantId: null }
      : baseHex;
  }

  override get size(): number {
    return this.base.size;
  }

  override get(key: string): IHex | undefined {
    const baseHex = this.base.get(key);
    return baseHex ? this.overlayHex(key, baseHex) : undefined;
  }

  override has(key: string): boolean {
    return this.base.has(key);
  }

  override keys(): MapIterator<string> {
    return this.base.keys();
  }

  override *entries(): MapIterator<[string, IHex]> {
    for (const [key, hex] of this.base.entries()) {
      yield [key, this.overlayHex(key, hex)];
    }
  }

  override *values(): MapIterator<IHex> {
    for (const [key, hex] of this.base.entries()) {
      yield this.overlayHex(key, hex);
    }
  }

  override [Symbol.iterator](): MapIterator<[string, IHex]> {
    return this.entries();
  }

  override forEach(
    callbackfn: (value: IHex, key: string, map: Map<string, IHex>) => void,
    thisArg?: unknown,
  ): void {
    for (const [key, hex] of this.entries()) {
      callbackfn.call(thisArg, hex, key, this);
    }
  }

  override set(_key: string, _value: IHex): this {
    throw new TypeError('OccupiedLosHexMap is read-only');
  }

  override delete(_key: string): boolean {
    throw new TypeError('OccupiedLosHexMap is read-only');
  }

  override clear(): void {
    throw new TypeError('OccupiedLosHexMap is read-only');
  }
}

function buildRosterUnitTypeLookup(
  rosterUnits: readonly Pick<IGameUnit, 'id' | 'unitType'>[] | undefined,
): ReadonlyMap<string, string> | undefined {
  if (!rosterUnits || rosterUnits.length === 0) return undefined;
  let lookup: Map<string, string> | undefined;
  for (const unit of rosterUnits) {
    if (unit.unitType === undefined) continue;
    if (!lookup) lookup = new Map();
    lookup.set(unit.id, unit.unitType);
  }
  return lookup;
}

/**
 * Resolve the single authoritative occupied LOS grid and calculation options
 * for direct attacks, previews, cached projections, indirect/C3 spotters,
 * fog-of-war visibility, server replay, and AI vision.
 */
export function resolveOccupiedLineOfSightContext({
  grid,
  units,
  rosterUnits,
  optionalRules,
}: IOccupiedLineOfSightContextInput): IOccupiedLineOfSightContext {
  const baseLosOptions = lineOfSightOptionsFromOptionalRules(optionalRules);
  if (!grid) {
    return { grid: EMPTY_CLEAR_GRID, losOptions: baseLosOptions };
  }
  if (!units) {
    return { grid, losOptions: baseLosOptions };
  }

  const sightLevels = new Map<string, IUnitSightLevel | undefined>();
  const unitSight = (unitId: string): IUnitSightLevel | undefined => {
    const unit = units[unitId];
    if (!unit) return undefined;
    if (!sightLevels.has(unitId)) {
      sightLevels.set(unitId, unitSightLevel(unit));
    }
    return sightLevels.get(unitId);
  };

  let rosterUnitTypeById: ReadonlyMap<string, string> | undefined;
  let rosterLookupInitialized = false;
  let groundedDropShipOccupants:
    | Record<string, ILOSUnitOccupantState>
    | undefined;
  let dropShipIdsByCoordKey: Map<string, string[]> | undefined;

  for (const unit of Object.values(units)) {
    if (!unit.position) continue;

    let rosterUnitType: string | undefined;
    if (rosterUnits !== undefined && unit.unitType === undefined) {
      if (!rosterLookupInitialized) {
        rosterUnitTypeById = buildRosterUnitTypeLookup(rosterUnits);
        rosterLookupInitialized = true;
      }
      rosterUnitType = rosterUnitTypeById?.get(unit.id);
    }

    const occupant = groundedDropShipOccupant(unit, rosterUnitType);
    if (!occupant) continue;

    if (!groundedDropShipOccupants || !dropShipIdsByCoordKey) {
      groundedDropShipOccupants = {};
      dropShipIdsByCoordKey = new Map();
    }
    // Dropship.java:581-589: a grounded ship fills its centre and all six
    // neighbours. Off-board footprint hexes are never traced.
    const footprint: IHexCoordinate[] = [];
    for (const coord of groundedDropShipFootprint(unit.position, unit.facing)) {
      const coordKey = coordToKey(coord);
      if (!grid.hexes.has(coordKey)) continue;
      footprint.push(coord);
      const ids = dropShipIdsByCoordKey.get(coordKey);
      if (ids === undefined) dropShipIdsByCoordKey.set(coordKey, [unit.id]);
      else ids.push(unit.id);
    }
    // Dropship.java:538-546 (48fcb2f64). Retain the legacy endpoint
    // default if the hull is unknown. Intervening ships still count as 10.
    const spheroid = resolveDropshipIsSpheroid(unit.motionType);
    groundedDropShipOccupants[unit.id] = {
      ...occupant,
      footprint,
      ...(spheroid !== undefined && { sightHeight: spheroid ? 9 : 4 }),
    };
  }

  if (!groundedDropShipOccupants || !dropShipIdsByCoordKey) {
    return { grid, losOptions: { ...baseLosOptions, unitSight } };
  }

  return {
    grid: {
      ...grid,
      hexes: new OccupiedLosHexMap(grid.hexes, dropShipIdsByCoordKey),
    },
    losOptions: {
      ...baseLosOptions,
      unitSight,
      occupants: groundedDropShipOccupants,
      occupantIdsByHex: dropShipIdsByCoordKey,
    },
  };
}

/**
 * LOS options for one attacker/target pair from a shared occupied context.
 * Build the context once per board state, then call this per pair or per
 * cursor hex (pass only `attackerId` when the far end is an empty hex). It
 * returns the shared options object unchanged when no identity is given, so
 * whole-map sweeps allocate nothing extra (`LosEffects.java:1539-1541`).
 */
export function losOptionsForEndpoints(
  context: Pick<IOccupiedLineOfSightContext, 'losOptions'>,
  attackerId?: string,
  targetId?: string,
  units?: IOccupiedLineOfSightContextInput['units'],
): ILOSCalculationOptions {
  if (attackerId === undefined && targetId === undefined) {
    return context.losOptions;
  }
  const attacker = attackerId === undefined ? undefined : units?.[attackerId];
  const target = targetId === undefined ? undefined : units?.[targetId];
  // LosEffects.java:803-805,1538-1541,1771-1793 at 48fcb2f64a1b.
  // Air attacks do not trace intervening ground units. For a divided line,
  // only an eligible endpoint can influence the choice through cover.
  const ignoreGroundUnits =
    context.losOptions.occupants &&
    ((attacker && isAirborneGameUnit(attacker)) ||
      (target && isAirborneGameUnit(target)));
  return {
    ...context.losOptions,
    ...(ignoreGroundUnits && {
      occupants: undefined,
      occupantIdsByHex: undefined,
    }),
    ...(!unitUsesMekCover(attacker) && { attackerCanTakePartialCover: false }),
    ...(!unitUsesMekCover(target) && { targetCanTakePartialCover: false }),
    ...(attackerId !== undefined ? { attackerId } : {}),
    ...(targetId !== undefined ? { targetId } : {}),
  };
}

/**
 * Trace a normal unit-to-hex line, excluding only its two endpoints.
 * Use losOptionsForEndpoints directly when a caller also needs the options
 * for a second calculation, a classifier or damageable cover.
 */
export function calculateOccupiedLOS(
  context: IOccupiedLineOfSightContext,
  from: IHexCoordinate,
  to: IHexCoordinate,
  attackerId: string,
  targetId?: string,
  units?: IOccupiedLineOfSightContextInput['units'],
): ILOSResult {
  return calculateLOS(
    from,
    to,
    context.grid,
    undefined,
    undefined,
    losOptionsForEndpoints(context, attackerId, targetId, units),
  );
}
