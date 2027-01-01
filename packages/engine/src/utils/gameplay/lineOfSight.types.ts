import type { IHexCoordinate } from '@/types/gameplay/HexGridInterfaces';
import type { TerrainType } from '@/types/gameplay/TerrainTypes';

/**
 * Result of LOS calculation.
 */
export interface ILOSResult {
  /** Actual trace endpoints when multi-hex LOS selects a secondary position. */
  readonly lineOrigin?: IHexCoordinate;
  readonly lineTarget?: IHexCoordinate;
  /** Whether LOS exists */
  readonly hasLOS: boolean;
  /** Hex that blocks LOS (if blocked) */
  readonly blockedBy?: IHexCoordinate;
  /** Terrain type that blocks (if blocked) */
  readonly blockingTerrain?: TerrainType;
  /** Pure terrain elevation that blocks LOS without a blocking terrain feature */
  readonly blockingElevation?: number;
  /** Set by `sightOfShot`: seen, but a building keeps shots off this infantry. */
  readonly infantryProtected?: true;
  /** All intervening hexes (excluding endpoints) */
  readonly interveningHexes: readonly IHexCoordinate[];
  /** Intervening terrain that affects LOS as a to-hit/visibility modifier */
  readonly interveningTerrainEffects: readonly ILOSInterveningTerrainEffect[];
  /** Minimum represented water depth across endpoints and traced LOS path */
  readonly minimumWaterDepth: number;
  /** Damageable terrain/object providers that supply represented partial cover */
  readonly damageableCoverProviders: readonly ILOSDamageableCoverProvider[];
  /**
   * Set only on a clear LOS when the hex next to the target tops out exactly
   * at the target's height and the attacker is not higher (`LosEffects.java:1770-1781`).
   */
  readonly targetPartialCover?: true;
  /** Mirror of `targetPartialCover` for the hex next to the attacker (`LosEffects.java:1782-1793`). */
  readonly attackerPartialCover?: true;
}

export interface ILOSInterveningTerrainEffect {
  readonly coord: IHexCoordinate;
  readonly terrain: TerrainType;
  readonly modifier: number;
}

type LOSDamageableCoverProviderKind =
  | 'building'
  | 'fuel-tank'
  | 'grounded-dropship';
export type LOSDamageableBuildingClass = 'hard' | 'soft';
export type LOSDamageableCoverSide = 'attacker' | 'target';

export interface ILOSDamageableCoverProvider {
  readonly coord: IHexCoordinate;
  readonly kind: LOSDamageableCoverProviderKind;
  readonly side: LOSDamageableCoverSide;
  readonly terrain?: TerrainType.Building;
  readonly height: number;
  readonly totalElevation: number;
  readonly unitId?: string;
  readonly unitType?: string;
  readonly buildingId?: string;
  readonly fuelTankId?: string;
  readonly constructionFactor?: number;
  readonly buildingClass?: LOSDamageableBuildingClass;
}

export interface ILOSUnitOccupantState {
  /** On-board sight endpoints, center first then clockwise from facing. */
  readonly footprint?: readonly IHexCoordinate[];
  /** Height as a sight endpoint, distinct from intervening cover height. */
  readonly sightHeight?: number;
  readonly id?: string;
  readonly unitType?: string;
  readonly destroyed?: boolean;
  readonly airborne?: boolean;
  readonly grounded?: boolean;
  readonly altitude?: number;
}

/** How high a unit's top is in the hex it is seen in. */
export interface IUnitSightLevel {
  /** Levels above the hex surface; undefined on the ground or the bottom. */
  readonly heldLevel?: number;
  /** `Entity.height()`: 0 for a vehicle, a trooper or a prone 'Mech. */
  readonly height: number;
  readonly hovers: boolean;
  /** A ship, hydrofoil or submarine. */
  readonly naval?: boolean;
}

export interface ILOSCalculationOptions {
  /** Sight level by unit id; an endpoint without one is a standing 'Mech. */
  readonly unitSight?: (unitId: string) => IUnitSightLevel | undefined;
  /** Preserve current MekStation diagram-style terrain-effect checks by default. */
  readonly tacOpsLosDiagram?: boolean;
  /** Optional unit state keyed by hex occupantId for entity-aware LOS providers. */
  readonly occupants?: Readonly<Record<string, ILOSUnitOccupantState>>;
  /**
   * Every occupant id per hex key, covering multi-hex footprints. When set,
   * LOS reads it instead of the single `hex.occupantId`.
   */
  readonly occupantIdsByHex?: ReadonlyMap<string, readonly string[]>;
  /** The attacking unit never obstructs its own LOS (`LosEffects.java:1539-1541`). */
  readonly attackerId?: string;
  /** The target unit never obstructs LOS to itself (`LosEffects.java:1539-1541`). */
  readonly targetId?: string;
  /** False for an attacker that cannot take partial cover (not a standing Mek). Default true. */
  readonly attackerCanTakePartialCover?: boolean;
  /** False for a target that cannot take partial cover (not a standing Mek). Default true. */
  readonly targetCanTakePartialCover?: boolean;
  /** Levels added to the shooter's height for the intervening terrain. */
  readonly attackerHeightBonus?: number;
}

export type LOSDensityFamily =
  | 'woods-smoke'
  | 'heavy-industrial'
  | 'planted-field';

type EndpointWaterState = 'land' | 'in-water' | 'underwater';

export interface IEndpointWaterContext {
  readonly terrainString: string | undefined;
  readonly baseElevation: number;
  readonly losElevation?: number;
}

export interface IEndpointWaterStatus {
  /** A hovercraft on the water is above it (TW p. 102, LosEffects.java:1226). */
  readonly hovers?: boolean;
  readonly state: EndpointWaterState;
  readonly depth: number;
}

export interface ISameBuildingContext {
  readonly buildingId: string;
  readonly endpointElevationDifference: number;
}
