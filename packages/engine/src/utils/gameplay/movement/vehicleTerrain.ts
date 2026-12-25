/**
 * The ground a tracked, wheeled, hover or WiGE vehicle may not enter, and what
 * Cross-Country, Scout Bike, a bulldozer and a bicycle or monocycle chassis
 * change about it, and the jungle no walking unit may enter (MegaMek
 * 48fcb2f64, Tank.java:838-975, SupportTank.java:235-266, and
 * Mek.java:5090-5125 for 'Mechs on tracks). A 'Mech drives only as a QuadVee
 * here. Water is ruled elsewhere; these maps have no magma or geysers. Only the
 * hex entered is asked: MegaMek also forbids leaving such a hex
 * (MoveStep.java:4262-4285) since it never puts a unit there, but deployment
 * here may, so leaving stays allowed.
 */
import type { IUnitGameState, MovementTravelMode } from '@/types/gameplay';

import {
  TerrainType,
  type ITerrainFeature,
} from '@/types/gameplay/TerrainTypes';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { foliageLevel, isFoliage } from '@/utils/gameplay/foliage';
import { hasQuirk } from '@/utils/gameplay/quirkModifiers/catalog';
import { hasSPA } from '@/utils/gameplay/spaModifiers/canonicalize';

import type { IMovementCostContext } from './costContext';

import { hasQuadVeeWheels, isDrivingQuadVee, isQuadVee } from './quadVee';
import { isRuntimeConversionInProgress } from './runtimeConversionMode';

type GroundMotive = 'tracked' | 'wheeled' | 'hover';
type VehicleMotive = GroundMotive | 'wige';

/** What a vehicle's chassis changes about the ground it may enter. */
export interface IVehicleTerrainFacts {
  /** Its own motive type, which a jump does not say. */
  readonly motive: VehicleMotive;
  readonly support?: true;
  readonly superheavy?: true;
  readonly scoutBike?: true;
  /** A support vehicle on a bicycle or monocycle chassis. */
  readonly cycle?: true;
  readonly bulldozer?: true;
  /**
   * A QuadVee on its tracks or wheels, or on its way to or from them. No road
   * and no driver opens ground to it, and water keeps one that converts out
   * (Mek.java:5090-5125).
   */
  readonly quadVee?: 'driving' | 'converting';
  /** It has lost the road bonus for the rest of the turn (`roadBonus.ts`). */
  readonly roadBonusLost?: true;
}

/** A combat vehicle heavier than this is superheavy (BLKTankFile.java:94-120). */
const SUPERHEAVY_OVER_TONS = { tracked: 100, wheeled: 80, hover: 50 } as const;

const isMotive = (type: string | undefined): type is GroundMotive =>
  type === 'tracked' || type === 'wheeled' || type === 'hover';

/** What `vehicleTerrainFacts` reads, of a unit on the roster or in a battle. */
export type DrivenChassis = {
  readonly unitType?: string;
  readonly motionType?: string;
} & Partial<
  Pick<
    IUnitGameState,
    | 'tonnage'
    | 'unitQuirks'
    | 'terrainGear'
    | 'isQuad'
    | 'conversionMode'
    | 'pendingConversionStepCount'
    | 'pendingConversionMpCost'
    | 'criticalSlotManifest'
    | 'roadBonusLost'
  >
>;

/** The facts of what drives on one of these motive types; none for others. */
export function vehicleTerrainFacts(
  unit: DrivenChassis,
): IVehicleTerrainFacts | undefined {
  const converts = isRuntimeConversionInProgress(unit);
  if (isQuadVee(unit) && (converts || isDrivingQuadVee(unit))) {
    const wheels = unit.conversionMode === 'wheeled' || hasQuadVeeWheels(unit);
    return {
      motive: wheels ? 'wheeled' : 'tracked',
      quadVee: converts ? 'converting' : 'driving',
    };
  }
  const support = unit.unitType === UnitType.SUPPORT_VEHICLE;
  const motive = unit.motionType?.toLowerCase();
  if (!(support || unit.unitType === UnitType.VEHICLE)) return undefined;
  if (motive === 'wige') return { motive };
  if (!isMotive(motive)) return undefined;
  return {
    motive,
    ...(support && { support }),
    ...((unit.tonnage ?? 0) > SUPERHEAVY_OVER_TONS[motive] && {
      superheavy: true,
    }),
    ...(hasQuirk(unit.unitQuirks ?? [], 'scout_bike') && { scoutBike: true }),
    ...(support && unit.terrainGear?.includes('cycle') && { cycle: true }),
    ...(unit.terrainGear?.includes('bulldozer') && { bulldozer: true }),
    ...(unit.roadBonusLost && { roadBonusLost: true }),
  };
}

/**
 * Whether the feature stops this motive type, before any road or ability.
 * Mechanized infantry have the same table (ConvInfantry.java:1861-1958).
 */
export function motiveBars(
  { type, level }: ITerrainFeature,
  movementType: MovementTravelMode,
): boolean {
  const wheeled = movementType === 'wheeled';
  switch (type) {
    case TerrainType.LightWoods:
      return movementType !== 'tracked';
    case TerrainType.HeavyWoods:
    case TerrainType.Jungle:
      return true;
    case TerrainType.Rough:
      return wheeled || level >= 2;
    case TerrainType.Rubble:
      return wheeled || level >= 6;
    case TerrainType.Snow:
      return wheeled && level >= 2;
    default:
      return false;
  }
}

type MoverContext = Pick<
  IMovementCostContext,
  'pilotAbilities' | 'vehicleTerrain'
>;

/** A combat vehicle's driver with Cross-Country. */
function crossCountry({
  pilotAbilities,
  vehicleTerrain,
}: MoverContext): boolean {
  return (
    vehicleTerrain !== undefined &&
    !vehicleTerrain.support &&
    !vehicleTerrain.quadVee &&
    hasSPA(pilotAbilities ?? [], 'cross_country')
  );
}

/**
 * The feature that keeps the mover out of a hex, if any. A mover with no facts
 * is an ordinary combat vehicle. A road in the hex opens it to a combat vehicle
 * (not rough under tracks); support vehicles and QuadVees get no such help.
 */
export function vehicleBarringFeature(
  features: readonly ITerrainFeature[],
  movementType: MovementTravelMode,
  context: MoverContext,
): ITerrainFeature | undefined {
  const facts = context.vehicleTerrain;
  const road = features.some(({ type }) => type === TerrainType.Road);
  // A WiGE flies one level up, below the tops of the woods and over the rest;
  // a road lets even a support vehicle through (Tank.java:952-973).
  if (movementType === 'wige' && facts?.motive === 'wige' && !road) {
    return features.find(isFoliage);
  }
  if (!isMotive(movementType)) return undefined;
  const combat = !facts?.support && !facts?.quadVee;
  const superheavy = combat && facts?.superheavy === true;
  const trained = !superheavy && crossCountry(context);
  return features.find((feature) => {
    const { type, level } = feature;
    if (!motiveBars(feature, movementType)) return false;
    const rough = type === TerrainType.Rough;
    if (
      facts?.bulldozer &&
      type === TerrainType.Rubble &&
      movementType !== 'hover'
    )
      return false;
    if (combat && road && !(rough && movementType === 'tracked')) return false;
    // Cross-Country leaves only deep snow under wheels.
    if (trained) return type === TerrainType.Snow;
    if (superheavy) {
      return movementType === 'wheeled'
        ? type !== TerrainType.Snow
        : !rough && type !== TerrainType.Rubble;
    }
    return !(
      (facts?.cycle || (combat && facts?.scoutBike)) &&
      type === TerrainType.LightWoods &&
      level === 1 &&
      movementType !== 'tracked'
    );
  });
}

const KEEPS: Partial<Record<TerrainType, string>> = {
  [TerrainType.LightWoods]: 'Light woods keep',
  [TerrainType.HeavyWoods]: 'Heavy woods keep',
  [TerrainType.Jungle]: 'Jungle keeps',
  [TerrainType.Rough]: 'Rough ground keeps',
  [TerrainType.Rubble]: 'Rubble keeps',
  [TerrainType.Snow]: 'Deep snow keeps',
};

/**
 * Whether this is a 'Mech or ProtoMech on its legs or jumping, which ultra heavy
 * jungle stops (Mek.java:5108, ProtoMek.java:1146).
 */
function isWalker(
  movementType: MovementTravelMode,
  context: IMovementCostContext,
): boolean {
  return (
    (movementType === 'walk' ||
      movementType === 'run' ||
      movementType === 'jump') &&
    context.vehicleTerrain === undefined &&
    context.movementTerrainProfile !== 'infantry'
  );
}

/**
 * Why a vehicle or a walking unit may not enter, or land in, a hex. A paved hex
 * counts as moving along the road (MoveStep.java:4170-4192). Mechanized infantry
 * have their own rule in `infantryTerrain.ts`.
 */
export function groundEntryBlockedReason({
  movementType,
  terrain,
  context,
}: {
  readonly movementType: MovementTravelMode;
  readonly terrain: {
    readonly terrainFeatures: readonly ITerrainFeature[];
    readonly hasPavementSurfaceFeature: boolean;
  };
  readonly context: IMovementCostContext;
}): string | undefined {
  if (
    terrain.hasPavementSurfaceFeature ||
    context.pavementRoadBonusProfile === 'tacops_infantry'
  ) {
    return undefined;
  }
  const facts = context.vehicleTerrain;
  if (
    facts?.quadVee === 'converting' &&
    terrain.terrainFeatures.some(
      ({ type, level }) => type === TerrainType.Water && level > 0,
    ) &&
    !terrain.terrainFeatures.some(({ type }) => type === TerrainType.Ice)
  )
    return 'Water keeps a converting QuadVee out';
  if (isWalker(movementType, context)) {
    return terrain.terrainFeatures.some((feature) => foliageLevel(feature) > 2)
      ? 'Ultra heavy jungle keeps walking units out'
      : undefined;
  }
  // A QuadVee that converts to its legs is still held by its tracks.
  const motive =
    movementType === 'jump' || facts?.quadVee ? facts?.motive : movementType;
  if (!motive) return undefined;
  const barring = vehicleBarringFeature(
    terrain.terrainFeatures,
    motive,
    context,
  );
  const vehicles = motive === 'wige' ? 'WiGE' : motive;
  return barring && `${KEEPS[barring.type]} ${vehicles} vehicles out`;
}

/**
 * Cross-Country pays double for the woods, jungle, rough and rubble that would
 * otherwise stop the vehicle (Terrain.java:411-433, 455-460, 555-560).
 */
export function vehicleTerrainCostFactor(
  feature: ITerrainFeature,
  movementType: MovementTravelMode,
  context: IMovementCostContext,
): 1 | 2 {
  return isMotive(movementType) &&
    feature.type !== TerrainType.Snow &&
    motiveBars(feature, movementType) &&
    crossCountry(context)
    ? 2
    : 1;
}
