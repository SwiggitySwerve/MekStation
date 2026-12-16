/**
 * Types and limits shared by the tabletop scenery model and its populator.
 *
 * @spec openspec/specs/tactical-map-interface/spec.md
 */
import type { IHexCoordinate, IHexTerrain } from '@/types/gameplay';

/** Every prop footprint stays inside this radius (hex apothem is 34.6). */
export const SCENERY_FOOTPRINT_RADIUS = 30;
/** On an occupied hex no footprint enters this radius around the unit. */
export const SCENERY_OCCUPIED_CLEAR_RADIUS = 18;
/** Tallest prop allowed on an occupied hex, in world units. */
export const SCENERY_OCCUPIED_MAX_HEIGHT = 11;

export enum SceneryPropKind {
  Building = 'building',
  Tree = 'tree',
  Rock = 'rock',
  Block = 'block',
  Tank = 'tank',
}

export type SceneryRoof = 'gable' | 'hip' | 'flat' | 'shed';

export enum SceneryTreeVariant {
  Pine = 0,
  DarkPine = 1,
  Broadleaf = 2,
}

/** Number of distinct rock outlines available as shared defs. */
export const SCENERY_ROCK_VARIANTS = 4;

interface ISceneryPropBase {
  readonly x: number;
  readonly y: number;
  /** Bounding radius of the ground footprint. */
  readonly radius: number;
  readonly height: number;
  /** Ground yaw in radians. */
  readonly yaw: number;
  readonly variant: number;
}

export interface ISceneryBuilding extends ISceneryPropBase {
  readonly kind: SceneryPropKind.Building;
  readonly width: number;
  readonly depth: number;
  readonly roof: SceneryRoof;
  readonly roofRise: number;
  readonly wallTone: number;
  readonly roofTone: number;
  readonly windows: number;
}

export interface ISceneryBlock extends ISceneryPropBase {
  readonly kind: SceneryPropKind.Block;
  readonly width: number;
  readonly depth: number;
  readonly tone: number;
}

export interface ISceneryRoundProp extends ISceneryPropBase {
  readonly kind:
    | SceneryPropKind.Tree
    | SceneryPropKind.Rock
    | SceneryPropKind.Tank;
}

export type ISceneryProp = ISceneryBuilding | ISceneryBlock | ISceneryRoundProp;

export interface ISceneryPlan {
  readonly props: readonly ISceneryProp[];
  readonly subdued: boolean;
}

export interface ISceneryPlanInput {
  readonly hex: IHexCoordinate;
  readonly terrain?: IHexTerrain;
  readonly occupied: boolean;
  readonly subdued: boolean;
}

/** Palette sizes; indices are resolved by the renderer's palette owner. */
export const SCENERY_WALL_TONES = 6;
export const SCENERY_ROOF_TONES = 6;
export const SCENERY_BLOCK_TONES = 3;

export type SceneryTheme =
  | 'lightUrban'
  | 'mediumUrban'
  | 'heavyUrban'
  | 'industrial'
  | 'heavyWoods'
  | 'lightWoods'
  | 'rubble'
  | 'rough';
