import type {
  IMiniatureLoadout,
  IMiniatureMount,
  IMountStyle,
} from '@/components/gameplay/miniatureWorkshop/loadout/types';

import { mountStyle } from '@/components/gameplay/miniatureWorkshop/loadout/mountStyle';
/**
 * Geometry seats, in the same hundredths of height as the casting. Read
 * already authorized instances and the workshop's family classification.
 * A seat produces no hardware until a mount actually occupies it.
 * @spec openspec/changes/preview-equipped-miniatures/specs/unit-sprite-system/spec.md
 * @spec openspec/changes/preview-equipped-miniatures/specs/unit-editor/spec.md
 */
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import { compareMounts } from '../../loadout/equippedModel';
import { G, type P } from '../sculpt';

export interface IAtlasSeat {
  readonly id: string;
  readonly center: P;
  /** Width, distance from face to muzzle, height. */
  readonly size: P;
  readonly rear: boolean;
  readonly group: G;
  /** A sloping attachment plane still has horizontal muzzle axes. */
  readonly rake: number;
}

function seat(
  id: string,
  center: P,
  size: P,
  rear = false,
  rake = 0,
  group = G.Upper,
): IAtlasSeat {
  return { id, center, size, rear, rake, group };
}

export const ATLAS_SEATS = {
  rightArm: seat('arm-r', [23.36, -1.8, 71.22], [7.05, 7.6, 7.05], false, 0.35),
  leftArm: seat('arm-l', [-23.36, -1.8, 71.22], [6.2, 5.18, 6.2], false, 0.35),
  rightTorso: seat('upper-rt', [13.49, 9.25, 69.68], [5.97, 4.99, 6.04]),
  leftTorso: seat(
    'upper-lt',
    [-12.06, 8.91, 80.61],
    [5.71, 2.19, 9.13],
    false,
    -0.51,
  ),
  leftLower: seat('lower-lt', [-13.83, 6.51, 60.8], [3.86, 1.26, 9.93]),
  rearRight: seat('ct-aft-r', [2.97, -14.39, 74.14], [3.66, 3.07, 3.67], true),
  rearLeft: seat('ct-aft-l', [-2.97, -14.39, 74.14], [3.66, 3.07, 3.67], true),
  center: seat('ct', [0, 15.98, 72.31], [7.39, 3.4, 5.91]),
  backRight: seat('back-rt', [9.23, -18.12, 84.12], [6.8, 2.95, 5.46], true),
  backLeft: seat('back-lt', [-9.23, -18.12, 84.12], [6.8, 2.95, 5.46], true),
  rightArmBack: seat(
    'arm-aft-r',
    [23.36, -14.86, 71.22],
    [6.12, 3.59, 6.12],
    true,
    -0.31,
  ),
  leftArmBack: seat(
    'arm-aft-l',
    [-23.36, -14.86, 71.22],
    [6.12, 3.59, 6.12],
    true,
    -0.31,
  ),
  rightLeg: seat(
    'leg-r',
    [15.39, 7.74, 19.02],
    [5.32, 2.48, 6.01],
    false,
    0.17,
    G.Lower,
  ),
  leftLeg: seat(
    'leg-l',
    [-15.39, 7.74, 19.02],
    [5.32, 2.48, 6.01],
    false,
    0.17,
    G.Lower,
  ),
  rightLegBack: seat(
    'leg-aft-r',
    [15.39, -10.4, 21.4],
    [5.32, 2.48, 5.07],
    true,
    0,
    G.Lower,
  ),
  leftLegBack: seat(
    'leg-aft-l',
    [-15.39, -10.4, 21.4],
    [5.32, 2.48, 5.07],
    true,
    0,
    G.Lower,
  ),
  head: seat('head', [-7.79, 2.91, 89.29], [2.74, 2.63, 3.14]),
  headBack: seat('head-aft', [0, -3.71, 92.51], [4.31, 2.11, 2.56], true),
} as const;

export interface IAtlasFit {
  readonly mount: IMiniatureMount;
  readonly style: IMountStyle;
  readonly site: IAtlasSeat;
}

function seatFor(
  mount: IMiniatureMount,
  style: IMountStyle,
  ctIndex: number,
): IAtlasSeat | undefined {
  const s = ATLAS_SEATS;
  const back = mount.isRearMounted || style.family === 'jump';
  switch (mount.location) {
    case L.LEFT_ARM:
      return back ? s.leftArmBack : s.leftArm;
    case L.RIGHT_ARM:
      return back ? s.rightArmBack : s.rightArm;
    case L.RIGHT_TORSO:
      return back ? s.backRight : s.rightTorso;
    case L.LEFT_TORSO:
      if (back) return s.backLeft;
      return style.size === 1 &&
        ['missile', 'streak', 'rocket'].includes(style.family)
        ? s.leftLower
        : s.leftTorso;
    case L.CENTER_TORSO:
      return back ? (ctIndex % 2 ? s.rearRight : s.rearLeft) : s.center;
    case L.HEAD:
      return back ? s.headBack : s.head;
    case L.LEFT_LEG:
      return back ? s.leftLegBack : s.leftLeg;
    case L.RIGHT_LEG:
      return back ? s.rightLegBack : s.rightLeg;
  }
  return undefined;
}

/** Opposite directions use a half turn, maintaining a right-handed local
 * fitting frame. Parallel instances divide a station into equal bays. */
export function atlasFittings(loadout: IMiniatureLoadout): IAtlasFit[] {
  const groups = new Map<IAtlasSeat, IAtlasFit[]>();
  let rearCount = 0;
  for (const mount of [...loadout.equipment].sort(compareMounts)) {
    if (!mount.location) continue;
    const style = mountStyle(mount);
    if (style.internal && !loadout.showInternals) continue;
    const site = seatFor(mount, style, rearCount);
    if (!site) continue;
    if (!style.internal && mount.location === L.CENTER_TORSO && site.rear)
      rearCount++;
    const list = groups.get(site) ?? [];
    list.push({ site, mount, style });
    groups.set(site, list);
  }
  const result: IAtlasFit[] = [];
  for (const [site, group] of groups) {
    for (const internal of [false, true]) {
      const fits = group.filter((f) => f.style.internal === internal);
      const [w, d, h] = site.size;
      const n = fits.length;
      if (!n) continue;
      const cols = Math.max(1, Math.min(n, Math.round(Math.sqrt((n * w) / h))));
      const rows = Math.ceil(n / cols);
      const [x, y, z] = site.center;
      fits.forEach(({ mount, style }, i) => {
        const dz = ((0.5 * (rows - 1) - Math.floor(i / cols)) * h) / rows;
        const occupied = Math.min(cols, n - Math.floor(i / cols) * cols);
        const dx = (((i % cols) - 0.5 * (occupied - 1)) * w) / cols;
        const depth = internal ? (site.rear ? 2.7 : -2.7) : 0;
        result.push({
          mount,
          style,
          site: {
            ...site,
            center: [x + dx, y + dz * site.rake + depth, z + dz],
            size: [w / cols, d / Math.sqrt(n), h / rows],
          },
        });
      });
    }
  }
  return result;
}
