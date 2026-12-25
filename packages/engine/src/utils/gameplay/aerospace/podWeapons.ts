/**
 * Weapons an aircraft carries on its bomb points: what each is, and how those
 * aboard join the guns it was built with. MegaMek 48fcb2f64. `bombs.ts` owns
 * how many it may carry.
 */
import type { IHexGrid, IUnitGameState } from '@/types/gameplay';
import type { IWeapon } from '@/types/gameplay/CombatWeaponTypes';
import type { IAmmoSlotState } from '@/types/gameplay/GameSessionInterfaces';

import { FiringArc } from '@/types/gameplay';

import { gunsWithMountsBelow, mountsBelow } from '../underwaterGuns';
import { bombsOf, POD_TYPES, POD_ITEMS, type PodType } from './bombs';
import { weaponsWhereItIs } from './flightRanges';

type PodWeapon = Pick<
  IWeapon,
  'shortRange' | 'mediumRange' | 'longRange' | 'damage' | 'attackValues'
>;

/**
 * An aircraft in flight fires over the ranges of its kind, not those the
 * weapon has on the ground: 6 and 12, or 12 and 24 for the air-to-air missiles
 * (WeaponType.java:1152-1157, CapitalRangeBombMissileWeapon.java), and only to
 * the bracket of the weapon (Compute.java:1546-1555): TAG short, others medium.
 */
const PODS: Record<PodType, PodWeapon> = {
  // BombISRL10.java:54-85; like every launcher here, the damage of its rack.
  rocketPod: {
    shortRange: 6,
    mediumRange: 12,
    longRange: 12,
    damage: 10,
    attackValues: [6, 6, 0, 0],
  },
  // ISBombTAG.java:53-70, WeaponType.java:834.
  tagPod: {
    shortRange: 6,
    mediumRange: 6,
    longRange: 6,
    damage: 0,
  },
  // ISAAAMissileWeapon.java:53-83.
  airToAirArrow: {
    shortRange: 12,
    mediumRange: 24,
    longRange: 24,
    damage: 20,
  },
  // ISLAAMissileWeapon.java:53-82.
  lightAirToAir: {
    shortRange: 12,
    mediumRange: 24,
    longRange: 24,
    damage: 6,
  },
};

/** An air-to-air missile, which hardly hits what is on the ground. */
export const isAirToAirMissile = (weaponName: string): boolean =>
  /air-to-air/i.test(weaponName);

const podId = (type: PodType): string => POD_ITEMS[type].weaponId;

/** Whether these rounds are those of a pod, which no unit owns for good. */
export const isPodRound = ({ weaponType }: IAmmoSlotState): boolean =>
  POD_TYPES.some((type) => podId(type) === weaponType);

const weaponId = (unitId: string, type: PodType, index: number): string =>
  `${unitId}-${podId(type)}-${index + 1}`;

/** TAG marks as often as it likes; every other pod holds one shot. */
const hasOneShot = (type: PodType): boolean => type !== 'tagPod';

type PodCarrier = Pick<IUnitGameState, 'id' | 'ammoState' | 'combatState'>;

const loadOf = (unit: Pick<IUnitGameState, 'combatState'>) =>
  unit.combatState?.kind === 'aero' ? unit.combatState.state.bombs : undefined;

const binsOf = (
  unit: Pick<IUnitGameState, 'ammoState'>,
  type: PodType,
): readonly IAmmoSlotState[] =>
  Object.values(unit.ammoState ?? {}).filter(
    ({ weaponType }) => weaponType === podId(type),
  );

/** The rounds of the pods it was just loaded with, one in each. */
export function withPodRounds<T extends PodCarrier>(unit: T): T {
  const load = loadOf(unit);
  const rounds = POD_TYPES.filter(hasOneShot).flatMap((type) =>
    Array.from({ length: bombsOf(load, type) }, (_, index) => {
      const id = weaponId(unit.id, type, index);
      const binId = `${podId(type)}-${index + 1}`;
      return {
        binId,
        weaponType: podId(type),
        location: 'none',
        remainingRounds: 1,
        maxRounds: 1,
        isExplosive: false,
        weaponId: id,
      } satisfies IAmmoSlotState;
    }),
  );
  return rounds.length === 0
    ? unit
    : {
        ...unit,
        ammoState: {
          ...unit.ammoState,
          ...Object.fromEntries(rounds.map((bin) => [bin.binId, bin])),
        },
      };
}

/**
 * The aircraft after a change to its rounds. A pod that has fired weighs
 * nothing any more (IBomber.java:208-219).
 */
export function withoutSpentPods<T extends PodCarrier>(unit: T): T {
  if (unit.combatState?.kind !== 'aero') return unit;
  const { state } = unit.combatState;
  const { bombs } = state;
  if (!bombs) return unit;
  const left = POD_TYPES.filter(hasOneShot).flatMap((type) => {
    const full = binsOf(unit, type).filter(
      ({ remainingRounds }) => remainingRounds > 0,
    ).length;
    return full === bombsOf(bombs, type) ? [] : [[type, full] as const];
  });
  return left.length === 0
    ? unit
    : {
        ...unit,
        combatState: {
          kind: 'aero' as const,
          state: { ...state, bombs: { ...bombs, ...Object.fromEntries(left) } },
        },
      };
}

/** The weapons on its bomb points; one that has fired stays, empty. */
export function podWeapons(unit: PodCarrier | undefined): readonly IWeapon[] {
  const load = unit && loadOf(unit);
  if (!load) return [];
  return POD_TYPES.flatMap((type) => {
    const count = hasOneShot(type)
      ? binsOf(unit, type).length
      : bombsOf(load, type);
    return Array.from(
      { length: count },
      (_, index): IWeapon => ({
        ...PODS[type],
        name: POD_ITEMS[type].weaponName,
        id: weaponId(unit.id, type, index),
        heat: 0,
        minRange: 0,
        inFlight: true,
        ammoPerTon: hasOneShot(type) ? 1 : -1,
        ammoWeaponType: podId(type),
        // MegaMek mounts them all in the nose (Aero.availableBombLocation).
        location: 'NOSE',
        mountingArc: FiringArc.Front,
        destroyed: false,
      }),
    );
  });
}

/**
 * A unit's weapons now: the guns over its ranges, and those it took aboard.
 * Without the board none is under water.
 */
export function weaponsNow(
  built: readonly IWeapon[],
  unit: IUnitGameState | undefined,
  grid?: IHexGrid,
): readonly IWeapon[] {
  const guns = gunsWithMountsBelow(
    weaponsWhereItIs(built, unit),
    mountsBelow(grid, unit),
    unit,
  );
  const pods = podWeapons(unit);
  return pods.length > 0 ? [...guns, ...pods] : guns;
}

/** The weapons of every unit now. */
export function weaponsAboard(
  built: Map<string, readonly IWeapon[]>,
  units: Readonly<Record<string, IUnitGameState>>,
  grid?: IHexGrid,
): Map<string, readonly IWeapon[]> {
  const loaded = Object.values(units).flatMap((unit) => {
    const own = built.get(unit.id) ?? [];
    const now = weaponsNow(own, unit, grid);
    return now === own ? [] : [[unit.id, now] as const];
  });
  return loaded.length > 0 ? new Map([...built, ...loaded]) : built;
}
