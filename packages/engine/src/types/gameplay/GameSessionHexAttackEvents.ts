import type { z } from 'zod';

import type { IFlak } from '@/utils/gameplay/artillery/flak';

import type { IWeaponAttackData } from './GameSessionAttackEvents';
import type { IHexCoordinate } from './HexGridInterfaces';

/**
 * What of a hex is shot at: its woods, its ice, its building, or woods or a
 * building to set it alight.
 * Artillery lands on the hex and all in it, and so does the bomb of a flying
 * battle armor squad, on its own hex.
 */
export type HexTargetKind =
  | 'woods'
  | 'ice'
  | 'building'
  | 'ignite'
  | 'artillery'
  | 'micro-bomb';

/** Special rounds of the tube artillery an order may name; FASCAM lays mines. */
export const ARTILLERY_ROUNDS = [
  'fascam',
  'smoke',
  'cluster',
  'flechette',
] as const;
export type ArtilleryRound = (typeof ARTILLERY_ROUNDS)[number];

/** What a demolition charge goes off in, other than a building. */
export type StructureKind = 'bridge' | 'fuel-tank';

/** How an aircraft drops bombs on a hex: out of a dive or in level flight. */
export type BombingKind = 'dive-bomb' | 'altitude-bomb';

/**
 * Bombs by type, then the weapons carried in their place. Battles recorded
 * before the later types hold the first two.
 */
export interface IBombLoad {
  readonly he: number;
  readonly cluster: number;
  readonly laserGuided?: number;
  readonly inferno?: number;
  readonly thunder?: number;
  readonly fuelAirSmall?: number;
  readonly fuelAirLarge?: number;
  readonly rocketPod?: number;
  readonly tagPod?: number;
  readonly airToAirArrow?: number;
  readonly lightAirToAir?: number;
}

/** The shape of a stored or sent bomb load, with the check its counts take. */
export const bombLoadShape = <Count extends z.ZodType<number>>(
  count: Count,
) => ({
  he: count,
  cluster: count,
  laserGuided: count.optional(),
  inferno: count.optional(),
  thunder: count.optional(),
  fuelAirSmall: count.optional(),
  fuelAirLarge: count.optional(),
  rocketPod: count.optional(),
  tagPod: count.optional(),
  airToAirArrow: count.optional(),
  lightAirToAir: count.optional(),
});

/**
 * A unit's declared fire at a hex, with each weapon's target number. Of a
 * bombing run there is one for each hex, with one shot for each bomb.
 */
export interface IHexAttackDeclaredPayload {
  readonly attackerId: string;
  readonly hex: IHexCoordinate;
  readonly targetKind: HexTargetKind | BombingKind;
  readonly range: number;
  readonly weaponAttacks: readonly IWeaponAttackData[];
  /** Indirect artillery: the friends that see the hex now. */
  readonly spotterIds?: readonly string[];
}

/** An indirect artillery shot: everyone learns of the shot, not of its hex. */
export interface IArtilleryFiredPayload {
  readonly attackerId: string;
  readonly weaponId: string;
  readonly weaponName: string;
  readonly heat: number;
  /** The shell comes down after this turn's movement. */
  readonly landsTurn: number;
}

/** One weapon's shot at a hex; `damage` is what the hex took. */
export interface IHexAttackResolvedPayload {
  readonly attackerId: string;
  readonly hex: IHexCoordinate;
  readonly targetKind: HexTargetKind | StructureKind | BombingKind;
  readonly weaponId: string;
  readonly weaponName: string;
  readonly roll: number;
  readonly toHitNumber: number;
  readonly hit: boolean;
  readonly damage: number;
  readonly heat: number;
  readonly shotsFired: number;
  /**
   * Where an artillery shell, or a bomb that missed, came down; absent when
   * nothing landed on the map.
   */
  readonly landed?: IHexCoordinate;
  /** The turn an indirect shell was fired; absent when it lands at once. */
  readonly firedTurn?: number;
  /** A homing round, with the unit marked by TAG that it followed, if any. */
  readonly homing?: { readonly targetId?: string };
  /** The special round that was fired. */
  readonly round?: ArtilleryRound;
  /** The shell bursts in the air: at whom and how high. */
  readonly flak?: IFlak;
  /** A friend watched the indirect shell land, so the next one is corrected. */
  readonly spotter?: {
    readonly forwardObserver?: true;
    readonly commImplant?: true;
  };
  /** The 2d6 to light the hex, and the number it needed; 0 always lights. */
  readonly ignitionRoll?: number;
  readonly ignitionNumber?: number;
}
