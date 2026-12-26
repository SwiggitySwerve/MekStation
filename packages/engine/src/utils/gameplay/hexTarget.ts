/**
 * Shooting at a hex: what can be targeted, the to-hit, and what the damage does
 * to the terrain. Rules and limits: hexTarget.RULES.md. MegaMek 48fcb2f64a1b.
 */
import type {
  HexTargetKind,
  IHex,
  IHexCoordinate,
  IHexGrid,
  ITerrainChangedPayload,
  ITerrainFeature,
  IToHitModifier,
} from '@/types/gameplay';

import {
  MovementType,
  RangeBracket,
  TerrainType,
  type IAttackerState,
} from '@/types/gameplay';
import { type RangedRules } from '@/types/gameplay/HouseRules';
import { computeBuildingDamageTerrainChange } from '@/utils/gameplay/damageableCover';
import { foliageLevel, isFoliage } from '@/utils/gameplay/foliage';
import { firesCanStart, isBurning } from '@/utils/gameplay/hexFire';
import { coordToKey } from '@/utils/gameplay/hexMath';
import { isFuelTankFeature } from '@/utils/gameplay/lineOfSight.terrain';
import {
  terrainFeaturesFromString,
  terrainStringFromFeatures,
} from '@/utils/gameplay/terrainEncoding';

import { rangedTargetNumber } from './toHit/aggregation';
import { calculateToHit } from './toHit/calculate';
import { calculateHexTargetTerrainModifier } from './toHit/environmentModifiers';

/** What a gun is aimed at; artillery has its own rules (artillery/RULES.md). */
export type TerrainTargetKind = Exclude<
  HexTargetKind,
  'artillery' | 'micro-bomb'
>;

/** Terrain factors of untouched foliage, light first (Terrains.java:591-606). */
const WOODS_FACTORS = [50, 90] as const;
const JUNGLE_FACTORS = [60, 100, 130] as const;
const ICE_FACTOR = 40;

/** The level foliage thins to at this factor: 50 or less is light, 90 or less
 * at most heavy. */
const thinnedLevel = (level: number, factor: number): number =>
  Math.min(level, factor <= 50 ? 1 : factor <= 90 ? 2 : 3);

/** A building that can be damaged. Fuel tanks explode and are not targets yet. */
export function isTargetableBuilding(feature: ITerrainFeature): boolean {
  return (
    feature.type === TerrainType.Building &&
    !isFuelTankFeature(feature) &&
    (feature.constructionFactor ?? 0) > 0
  );
}

/**
 * What of this hex a weapon can be aimed at; empty for open ground. Only woods
 * and buildings are lit on purpose, and only with Starting Fires
 * (ComputeToHitIsImpossible.java:1547-1560, Targetable.java:48-50).
 */
export function hexTargetKinds(
  hex: IHex | undefined,
  optionalRules: readonly string[] | undefined,
): readonly TerrainTargetKind[] {
  if (!hex) return [];
  const features = terrainFeaturesFromString(hex.terrain);
  const building = features.some(isTargetableBuilding);
  const woods = features.some(isFoliage);
  const ice = features.some(({ type }) => type === TerrainType.Ice);
  return [
    ...(building ? (['building'] as const) : []),
    ...(woods ? (['woods'] as const) : []),
    ...(ice ? (['ice'] as const) : []),
    ...((building || woods) &&
    firesCanStart(optionalRules) &&
    !isBurning(features)
      ? (['ignite'] as const)
      : []),
  ];
}

/**
 * The hex's terrain after `damage` to its woods or jungle, or undefined with
 * neither. The damage adds up across shots in the feature's terrain factor. At 0
 * they become rough; on the way there they thin out
 * (TWGameManager.java:12079-12150).
 */
export function damagedWoodsTerrain(
  terrain: string,
  damage: number,
): string | undefined {
  const features = terrainFeaturesFromString(terrain);
  const woods = features.find(isFoliage);
  if (!woods || !(damage > 0)) return undefined;
  const jungle = woods.type === TerrainType.Jungle;
  const level = foliageLevel(woods);
  const untouched = (jungle ? JUNGLE_FACTORS : WOODS_FACTORS)[level - 1] ?? 0;
  const factor = (woods.terrainFactor ?? untouched) - damage;
  const others = features.filter((feature) => feature !== woods);
  if (factor <= 0) {
    return terrainStringFromFeatures(
      others.some((feature) => feature.type === TerrainType.Rough)
        ? others
        : [...others, { type: TerrainType.Rough, level: 1 }],
    );
  }
  const thinned = thinnedLevel(level, factor);
  const lighter = thinned < level && {
    type: jungle ? TerrainType.Jungle : TerrainType.LightWoods,
    level: thinned,
  };
  return terrainStringFromFeatures(
    features.map((feature) =>
      feature !== woods
        ? feature
        : {
            ...woods,
            ...lighter,
            terrainFactor: factor,
          },
    ),
  );
}

/**
 * The hex's terrain after `damage` to its ice, or undefined without any. The
 * ice is gone at 0; until then it keeps what is left of its factor
 * (TWGameManager.java:12154-12163).
 */
function damagedIceTerrain(
  terrain: string,
  damage: number,
): string | undefined {
  const features = terrainFeaturesFromString(terrain);
  const ice = features.find(({ type }) => type === TerrainType.Ice);
  if (!ice || !(damage > 0)) return undefined;
  const terrainFactor = (ice.terrainFactor ?? ICE_FACTOR) - damage;
  return terrainStringFromFeatures(
    terrainFactor > 0
      ? features.map((each) =>
          each === ice ? { ...ice, terrainFactor } : each,
        )
      : features.filter((each) => each !== ice),
  );
}

/** The terrain change a hit on the hex makes, if any. Never mutates `grid`. */
export function computeHexTargetTerrainChange(options: {
  readonly grid: IHexGrid;
  readonly hex: IHexCoordinate;
  readonly kind: Exclude<TerrainTargetKind, 'ignite'>;
  readonly damage: number;
  readonly attackerId: string;
}): ITerrainChangedPayload | undefined {
  const { attackerId, damage, grid, kind } = options;
  const hex = grid.hexes.get(coordToKey(options.hex));
  if (!hex) return undefined;
  if (kind === 'building') {
    return computeBuildingDamageTerrainChange({
      grid,
      coord: options.hex,
      damage,
      attackerId,
    });
  }
  const terrain = (kind === 'ice' ? damagedIceTerrain : damagedWoodsTerrain)(
    hex.terrain,
    damage,
  );
  if (terrain === undefined) return undefined;
  return {
    hex: options.hex,
    terrain,
    elevation: hex.elevation,
    previousTerrain: hex.terrain,
    previousElevation: hex.elevation,
    reason: 'weapons_fire',
    sourceUnitId: attackerId,
  };
}

/**
 * Every projectile lands: clearing woods or ice, or a building next door, to damage or
 * to light it (WeaponHandler.java:1933-1939).
 */
export function hexTargetAllShotsHit(
  kind: TerrainTargetKind,
  distance: number,
  hex: IHex | undefined,
): boolean {
  return (
    kind === 'woods' ||
    kind === 'ice' ||
    isAdjacentBuilding(kind, distance, hex)
  );
}

function isAdjacentBuilding(
  kind: HexTargetKind,
  distance: number,
  hex: IHex | undefined,
): boolean {
  return (
    distance <= 1 &&
    (kind === 'building' ||
      (kind === 'ignite' &&
        terrainFeaturesFromString(hex?.terrain ?? '').some(
          isTargetableBuilding,
        )))
  );
}

/**
 * To-hit number of a hex. A hex is immobile (HexTarget.java:147-150) and its
 * own woods and smoke add nothing, a heavy industrial zone adds 1
 * (Compute.java:3184-3260, 3309-3311). An adjacent
 * building is hit without a roll (ComputeToHit.java:1100-1110): it gets the
 * target number 2, which every roll meets.
 */
export function hexTargetToHit(input: {
  readonly kind: TerrainTargetKind;
  readonly hex: IHex | undefined;
  readonly attacker: IAttackerState;
  readonly rules?: RangedRules;
  readonly range: number;
  readonly rangeBracket: RangeBracket;
  readonly minRange?: number;
  readonly weaponId?: string;
  readonly interveningTerrain: readonly IToHitModifier[];
  /** What a strafing run adds. It hits no building without a roll. */
  readonly flight?: IToHitModifier;
}): {
  readonly toHitNumber: number;
  readonly modifiers: readonly IToHitModifier[];
} {
  if (!input.flight && isAdjacentBuilding(input.kind, input.range, input.hex)) {
    return {
      toHitNumber: 2,
      modifiers: [
        {
          name: 'Adjacent building: automatic hit',
          value: 2,
          source: 'other',
        },
      ],
    };
  }
  const base = calculateToHit({
    rules: input.rules,
    attacker: input.attacker,
    target: {
      movementType: MovementType.Stationary,
      hexesMoved: 0,
      prone: false,
      immobile: true,
      partialCover: false,
    },
    rangeBracket: input.rangeBracket,
    range: input.range,
    minRange: input.minRange,
    weaponId: input.weaponId,
  });
  const ownTerrain = calculateHexTargetTerrainModifier(input.hex);
  const modifiers: IToHitModifier[] = [
    ...base.modifiers.map(({ name, value, source, description }) => ({
      name,
      value,
      source,
      description,
    })),
    ...(ownTerrain ? [ownTerrain] : []),
    ...(input.flight ? [input.flight] : []),
    ...input.interveningTerrain,
  ];
  return { toHitNumber: rangedTargetNumber(modifiers), modifiers };
}
