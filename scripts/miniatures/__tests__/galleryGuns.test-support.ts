import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type { IMiniatureMount } from '@/components/gameplay/miniatureWorkshop/loadout/types';

import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import type { createGalleryVerifier } from '../gallery/verify';

export const sections = [
  [L.HEAD, 1],
  [L.CENTER_TORSO, 2],
  [L.LEFT_LEG, 2],
  [L.RIGHT_LEG, 2],
  [L.LEFT_ARM, 8],
  [L.RIGHT_ARM, 8],
  [L.LEFT_TORSO, 12],
  [L.RIGHT_TORSO, 12],
] as const;
export const laser = 'Medium Laser';
export const rack = 'SRM 4';
export function row(location: L, names: readonly string[]): IMiniatureMount[] {
  return names.map((name, i) => ({
    instanceId: location + '-' + i,
    location,
    name,
    equipmentId: name,
    isRearMounted: false,
  }));
}
/** `row` with ids that also carry the gun's name. */
export function namedRow(
  location: L,
  names: readonly string[],
): IMiniatureMount[] {
  return row(location, names).map((gun, i) => ({
    ...gun,
    instanceId: `${location}:${i}:${gun.name}`,
  }));
}
/** A Medium Laser in every slot of `sections`. */
export const laserBattery = (make = row) =>
  sections.flatMap(([location, count]) =>
    make(location, Array<string>(count).fill(laser)),
  );
/** Four SRM 4 and then four LRM 15 in every section with room, the second
 * with one LRM 10 where it fills eight slots. */
export const launcherBanks = () =>
  [rack, 'LRM 15'].map((name) =>
    sections.flatMap(([location, count]) =>
      count < 8
        ? []
        : row(
            location,
            count === 8 && name === 'LRM 15'
              ? [name, name, 'LRM 10']
              : Array(4).fill(name),
          ),
    ),
  );
/** The guns most builds use, with their slots. */
export const ORDINARY_GUNS = [
  [laser, 1],
  ['Machine Gun', 1],
  ['SRM 2', 1],
  [rack, 1],
  ['LRM 5', 1],
  ['SRM 6', 2],
  ['LRM 10', 2],
  ['Large Laser', 2],
  ['LRM 15', 3],
  ['PPC', 3],
  ['AC/5', 4],
] as const;

const launchers = [
  'SRM 2',
  'SRM 4',
  'SRM 6',
  'Streak SRM 2',
  'Streak SRM 6',
  'LRM 5',
  'LRM 10',
  'LRM 15',
  'LRM 20',
  'MML 3',
  'MML 5',
  'MML 7',
  'MML 9',
  'ATM 3',
  'ATM 6',
  'ATM 9',
  'ATM 12',
];

/** Custom loadouts which each fitted model has to carry with a free face and
 * a clear window: a launcher of every size on both sides of the chest and on
 * both arms, and a rear gun at each place for one. The 47 lasers of `sections` only count the
 * places, and nobody builds such a mech. */
export const customLoadouts = [
  ...(
    [
      ['chest', L.LEFT_TORSO, L.RIGHT_TORSO],
      ['arms', L.LEFT_ARM, L.RIGHT_ARM],
    ] as const
  ).flatMap(([place, ...sides]) =>
    launchers.map((name) => ({
      id: `${place} ${name}`,
      loadout: sides.flatMap((l) => row(l, [name])),
    })),
  ),
  {
    id: 'rear',
    loadout: [L.CENTER_TORSO, L.LEFT_TORSO, L.RIGHT_TORSO].flatMap((l) =>
      row(l, [laser]).map((gun) => ({ ...gun, isRearMounted: true })),
    ),
  },
];

/** The triangles of `surfaces` that `rest` does not have. */
export function trianglesOnlyIn(
  surfaces: readonly IMiniatureSurface[],
  rest: readonly IMiniatureSurface[],
): IMiniatureSurface[] {
  const keys = ({ positions, indices }: IMiniatureSurface) =>
    Array.from({ length: indices.length / 3 }, (_, t) =>
      [0, 1, 2]
        .map((c) => {
          const at = indices[t * 3 + c] * 3;
          return positions.slice(at, at + 3).join();
        })
        .sort()
        .join('|'),
    );
  const kept = new Set(rest.flatMap(keys));
  return surfaces.flatMap((surface) => {
    const all = keys(surface);
    const indices = surface.indices.filter(
      (_, i) => !kept.has(all[Math.floor(i / 3)]),
    );
    return indices.length ? [{ ...surface, indices }] : [];
  });
}

function ordinaryRows() {
  const rows: { location: L; names: readonly string[] }[] = [];
  for (const [location, count] of sections) {
    const add = (names: readonly string[]) => rows.push({ location, names });
    for (const [gun, slots] of ORDINARY_GUNS) {
      for (let n = 1; n <= Math.min(4, Math.floor(count / slots)); n++)
        add(Array(n).fill(gun));
    }
    if (count >= 2) {
      const mixed = [laser, rack, 'Machine Gun'].slice(0, count);
      add(mixed);
      add([...mixed].reverse());
    }
    if (count < 8) continue;
    for (const third of ['SRM 2', rack, 'SRM 6', 'LRM 5', 'LRM 10']) {
      for (let i = 0; i < 3; i++) {
        const names = ['LRM 15', 'LRM 15'];
        names.splice(i, 0, third);
        add(names);
      }
    }
    for (const names of [
      ['LRM 10', 'Large Laser', 'SRM 2', 'LRM 5'],
      ['AC/5', 'PPC', laser],
      ['LRM 15', laser, rack, 'LRM 10'],
    ]) {
      add(names);
      add([...names].reverse());
    }
    for (let mask = 0; mask < 16; mask++)
      add([0, 1, 2, 3].map((i) => (mask & (1 << i) ? rack : laser)));
  }
  return rows;
}

/** Exercise the same second, third and fourth seats in the detailed face
 * and contact checks as in the collision check. Include model-specific pairs
 * on each arm, even when the two arms have different brackets. */
export function sameArmLoadouts(...pairs: (readonly string[])[]) {
  const arms = [L.LEFT_ARM, L.RIGHT_ARM];
  return [
    ...ordinaryRows().filter(
      ({ location, names }) => arms.includes(location) && names.length > 1,
    ),
    ...arms.flatMap((location) => pairs.map((names) => ({ location, names }))),
  ].map(({ location, names }) => ({
    id: [location, ...names].join('/'),
    loadout: row(location, names),
  }));
}

export function checkOrdinaryGuns(
  verifier: ReturnType<typeof createGalleryVerifier>,
) {
  for (const { location, names } of ordinaryRows()) {
    const issues = verifier.checkLoadout(row(location, names));
    expect([location, names, issues]).toEqual([location, names, []]);
  }
}
