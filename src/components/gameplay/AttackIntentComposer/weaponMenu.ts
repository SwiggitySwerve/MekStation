/**
 * What the weapon menu lists. The engine says which weapon reaches which enemy
 * and at what chance. This file only counts, groups by weapon type and chooses
 * the mount that a press of − or + means.
 */
import type { IAttackIntentState, WeaponFireMode } from '@/types/gameplay';

import {
  focusTargetReducer,
  setAssignmentModeReducer,
  toggleWeaponAssignmentReducer,
} from '@/lib/battle-session/planning/attackIntent';
import { isProtectedInfantry } from '@/utils/gameplay/buildingShelter';
import { hasGunneryAptitude } from '@/utils/gameplay/naturalAptitude';
import { getTwoD6HitProbability } from '@/utils/gameplay/toHit/forecast';

import type { IWeaponPaletteRow } from './composer.types';

import {
  battleGunTargets,
  type IBattleShooter,
  type IWeaponTarget,
} from '../compactBattle/battleAim';
import {
  reachesFartherIndirectly,
  volleyBlockedReason,
} from './AttackIntentComposer.model';
import { readyMount } from './compactShotFlow';

interface IReach {
  readonly need: number;
  readonly chance: number;
  readonly distance: number;
  /** The way to fire that this shot needs, where the present one falls short. */
  readonly mode?: WeaponFireMode;
}

/** What a weapon does to each enemy, by weapon id. */
export type IKnownShots = ReadonlyMap<
  string,
  ReadonlyMap<string, IWeaponTarget>
>;

/** Weapon id, then enemy id. */
export type IMenuReach = ReadonlyMap<string, ReadonlyMap<string, IReach>>;

function reachOfWeapon(
  shooter: IBattleShooter,
  intent: IAttackIntentState,
  weaponId: string,
  known?: ReadonlyMap<string, IWeaponTarget>,
): ReadonlyMap<string, IReach> {
  const { unit, weapons } = shooter.context;
  // The forecast of one weapon does not know the places of the others.
  if (volleyBlockedReason(intent, shooter.context)(weaponId)) return new Map();
  const aptitude = hasGunneryAptitude(unit?.abilities);
  const read = (
    shots: ReadonlyMap<string, IWeaponTarget>,
    mode?: WeaponFireMode,
  ) =>
    Array.from(shots, ([id, { combat, option }]): [string, IReach] => [
      id,
      {
        need: option.toHitNumber,
        chance: getTwoD6HitProbability(option.toHitNumber, aptitude),
        distance: combat.distance,
        mode,
      },
    ]);
  const now = new Map(
    read(known ?? battleGunTargets(shooter, intent, weaponId)),
  );
  const weapon = weapons.find(({ id }) => id === weaponId);
  if (!unit || !weapon || !reachesFartherIndirectly(weapon, unit)) return now;
  if (intent.assignments.some((shot) => shot.weaponId === weaponId)) return now;
  for (const { unitId } of shooter.targets) {
    if (now.has(unitId)) continue;
    const lobbed = assign(intent, weaponId, unitId, 'Indirect');
    const shots = battleGunTargets(shooter, lobbed, weaponId);
    for (const [id, reach] of read(shots, 'Indirect'))
      if (id === unitId) now.set(id, reach);
  }
  return now;
}

function assign(
  intent: IAttackIntentState,
  weaponId: string,
  targetId: string,
  mode?: WeaponFireMode,
): IAttackIntentState {
  const draft = toggleWeaponAssignmentReducer(
    focusTargetReducer(intent, targetId),
    weaponId,
  );
  return mode ? setAssignmentModeReducer(draft, weaponId, mode) : draft;
}

/** Every loaded, working weapon against every enemy the player can see. The
 * chances already hold what a second target costs. A weapon in `known` was
 * worked out for this draft already, for the map. */
export function menuReach(
  shooter: IBattleShooter | undefined,
  intent: IAttackIntentState,
  known?: IKnownShots,
): IMenuReach {
  return new Map(
    shooter?.context.weapons
      .filter(readyMount)
      .map(({ id }) => [
        id,
        reachOfWeapon(shooter, intent, id, known?.get(id)),
      ]),
  );
}

export interface IMenuEnemy {
  readonly id: string;
  readonly distance?: number;
  /** Best available mount, without changing the order of the targets. */
  readonly forecast?: IReach;
  /** How many weapons can hit it from here. */
  readonly reach: number;
  /** How many are aimed at it. */
  readonly aimed: number;
  /** No weapon reaches it because the building around it protects it. */
  readonly inBuilding?: boolean;
}

/** The enemies the player sees that no weapon reaches and that the building
 * around them protects. The building is the target instead. */
export function shelteredEnemies(
  shooter: IBattleShooter | undefined,
  reach: IMenuReach,
): ReadonlySet<string> {
  const { session, grid } = shooter?.context ?? {};
  if (!shooter || !session || !grid) return new Set();
  const { phase, turn, units } = session.currentState;
  const scene = { events: session.events, turn, phase, board: grid };
  const reached = new Set(
    [...reach.values()].flatMap((hit) => [...hit.keys()]),
  );
  return new Set(
    shooter.targets
      .map(({ unitId }) => unitId)
      .filter(
        (id) =>
          !reached.has(id) &&
          units[shooter.id] &&
          units[id] &&
          isProtectedInfantry(scene, units[shooter.id], units[id]),
      ),
  );
}

/** The enemies some weapon can hit, the nearest first. One with orders stays
 * in the list, so that its orders can be taken back. */
export function enemiesInReach(
  reach: IMenuReach,
  visible: readonly string[],
  rows: readonly IWeaponPaletteRow[],
): readonly IMenuEnemy[] {
  return visible
    .map((id) => {
      const hits = Array.from(reach.values()).flatMap((targets) => {
        const hit = targets.get(id);
        return hit && hit.chance > 0 ? [hit] : [];
      });
      return {
        id,
        distance: hits[0]?.distance,
        forecast: hits.reduce<IReach | undefined>(
          (best, hit) => (!best || hit.chance > best.chance ? hit : best),
          undefined,
        ),
        reach: hits.length,
        aimed: rows.filter((row) => row.assignedTargetId === id).length,
      };
    })
    .filter((enemy) => enemy.reach > 0 || enemy.aimed > 0)
    .sort((a, b) => (a.distance ?? Infinity) - (b.distance ?? Infinity));
}

export interface IMenuMount {
  readonly row: IWeaponPaletteRow;
  /** Its chance against the chosen enemy; 0 when it cannot hit. */
  readonly chance: number;
  readonly here: boolean;
  readonly mode?: WeaponFireMode;
}

export interface IWeaponType {
  readonly name: string;
  readonly mounts: readonly IMenuMount[];
  readonly here: number;
  readonly inReach: number;
  /** Weapons of the type that other enemies have. */
  readonly elsewhere: readonly {
    readonly targetId: string;
    readonly count: number;
  }[];
}

/** One entry for each weapon name, in the order of the record sheet. Those
 * that can do nothing against this enemy come last. */
export function weaponTypes(
  rows: readonly IWeaponPaletteRow[],
  reach: IMenuReach,
  targetId: string,
): readonly IWeaponType[] {
  return Array.from(new Set(rows.map((row) => row.weaponName)), (name) => {
    const mounts = rows
      .filter((row) => row.weaponName === name)
      .map((row) => ({
        row,
        chance: 0,
        ...reach.get(row.weaponId)?.get(targetId),
        here: row.assignedTargetId === targetId,
      }));
    const others = mounts.flatMap(({ row, here }) =>
      row.assignedTargetId && !here ? [row.assignedTargetId] : [],
    );
    return {
      name,
      mounts,
      here: mounts.filter(({ here }) => here).length,
      inReach: mounts.filter(({ chance }) => chance > 0).length,
      elsewhere: Array.from(new Set(others), (id) => ({
        targetId: id,
        count: others.filter((other) => other === id).length,
      })),
    };
  }).sort((a, b) => Number(isIdle(a)) - Number(isIdle(b)));
}

const isIdle = ({ here, inReach }: IWeaponType) => !here && !inReach;

/** + takes the free mount with the best chance. When none is free it moves the
 * best one from another enemy. The first on the record sheet wins a tie. */
export function moreMount(type: IWeaponType): IMenuMount | undefined {
  const able = type.mounts.filter(({ here, chance }) => !here && chance > 0);
  const free = able.filter(({ row }) => !row.assignedTargetId);
  return (free.length ? free : able).reduce<IMenuMount | undefined>(
    (best, mount) => (best && best.chance >= mount.chance ? best : mount),
    undefined,
  );
}

/** − takes the mount with the worst chance, the last on the record sheet when
 * they are equal. One that can no longer hit goes first. */
export function lessMount(type: IWeaponType): IMenuMount | undefined {
  return type.mounts
    .filter(({ here }) => here)
    .reduce<IMenuMount | undefined>(
      (worst, mount) => (worst && worst.chance < mount.chance ? worst : mount),
      undefined,
    );
}

/** One number, or the lowest and the highest when they differ. */
export function spread(values: readonly number[]): string | undefined {
  if (!values.length) return undefined;
  const [low, high] = [Math.min(...values), Math.max(...values)];
  return low === high ? String(low) : `${low}–${high}`;
}

/** The free weapons that go to an enemy as soon as it is chosen. Each one is
 * judged with the ones before it, since a prone unit fires one arm only. */
export function weaponsForNewTarget(
  shooter: IBattleShooter,
  intent: IAttackIntentState,
  targetId: string,
  switchedOff: ReadonlySet<string>,
): readonly { readonly weaponId: string; readonly mode?: WeaponFireMode }[] {
  if (intent.assignments.some((shot) => shot.targetId === targetId)) return [];
  const target = {
    ...shooter,
    targets: shooter.targets.filter(({ unitId }) => unitId === targetId),
  };
  const taken = new Set(intent.assignments.map(({ weaponId }) => weaponId));
  const chosen: { weaponId: string; mode?: WeaponFireMode }[] = [];
  let draft = intent;
  for (const weapon of shooter.context.weapons) {
    const { id: weaponId } = weapon;
    if (taken.has(weaponId) || switchedOff.has(weaponId) || !readyMount(weapon))
      continue;
    const shot = reachOfWeapon(target, draft, weaponId).get(targetId);
    if (!shot?.chance) continue;
    chosen.push({ weaponId, mode: shot.mode });
    draft = assign(draft, weaponId, targetId, shot.mode);
  }
  return chosen;
}
