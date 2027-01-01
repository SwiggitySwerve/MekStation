/**
 * A partial roster can leave a point free before a visible weapon's usual
 * position. These are the Workshop points of those visible weapons. Never
 * fill the roster from this table.
 * @spec docs/miniature-weapon-mounts.md
 */
import { MechLocation } from '@/types/construction/CriticalSlotAllocation';
import { FiringArc } from '@/types/gameplay';

import type { IMiniatureMount } from '../miniatureWorkshop/loadout/types';
import type { IBodyRequest } from './requests';

type Point = readonly [
  weapon: string,
  occurrence: number,
  location: MechLocation,
  point: string,
];

const torsoLasers = (at: number): readonly Point[] => [
  ['er-medium-laser', 1, MechLocation.LEFT_TORSO, 'left-torso-x' + at],
  ['er-medium-laser', 2, MechLocation.RIGHT_TORSO, 'right-torso-x' + at],
];
export const STOCK_WEAPON_POINTS: ReadonlyMap<string, readonly Point[]> =
  new Map<string, readonly Point[]>([
    [
      'battle-cobra-btl-c-2oj',
      [['er-medium-laser', 1, MechLocation.LEFT_ARM, 'left-arm-x3']],
    ],
    ['hachiwara-hca-3t', torsoLasers(2)],
    ['hachiwara-hca-4t', torsoLasers(3)],
    ['hachiwara-hca-4u', torsoLasers(3)],
    [
      'hankyu-e',
      [
        ['medium-pulse-laser', 1, MechLocation.LEFT_TORSO, 'left-torso-x2'],
        ['flamer', 1, MechLocation.LEFT_TORSO, 'left-torso-x3'],
      ],
    ],
    [
      'longbow-lgb-13nais',
      [
        ['er-medium-laser', 1, MechLocation.LEFT_LEG, 'left-leg-x2'],
        ['er-medium-laser', 2, MechLocation.RIGHT_LEG, 'right-leg-x2'],
      ],
    ],
    [
      'malak-c-mk-oc-comminus',
      [['er-medium-laser', 2, MechLocation.RIGHT_TORSO, 'right-torso-x2']],
    ],
    [
      'osprey-osp-36',
      [['er-medium-laser', 1, MechLocation.LEFT_ARM, 'left-arm-x2']],
    ],
  ]);

type Weapons = NonNullable<IBodyRequest['weapons']>;

/** A known front-facing occurrence may break a tie between compatible points.
 * The fitter still checks style and clearance against the other visible guns. */
export function preferredStockPoint(
  designId: string | undefined,
  weapons: Weapons,
  { id, mountingArc }: Weapons[number],
  key: string,
  mount: IMiniatureMount,
): string | undefined {
  if (
    !designId ||
    mount.isRearMounted !== false ||
    (mountingArc !== undefined && mountingArc !== FiringArc.Front)
  )
    return;
  const points = STOCK_WEAPON_POINTS.get(designId);
  if (!points) return;
  for (const [weapon, occurrence, location, point] of points) {
    if (
      key === weapon &&
      mount.location === location &&
      id === designId + '-' + weapon + '-' + occurrence &&
      weapons.filter((row) => row.id === id).length === 1
    )
      return point;
  }
  return;
}
