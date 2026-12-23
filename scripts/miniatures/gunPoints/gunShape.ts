/**
 * The room a full size gun needs where it meets the armor: its cross section
 * and the part of its rear end which has to be buried. Both come from the gun
 * the app draws on a seat, so no size is stated here.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Ray, Vector3 } from 'three';

import type { ModuleStyle } from '@/components/gameplay/miniatureAssets/weapons';
import type { IGunSizing } from '@/components/gameplay/miniatureAssets/weaponSize';
import type { ISeatHardpoint } from '@/components/gameplay/miniatureHierarchy/hardpoints';

import { seatHardware } from '@/components/gameplay/miniatureAssets/seatHardware';
import { groupBounds } from '@/components/gameplay/miniatureAssets/surfaces';
import {
  LEVELS,
  MountLevel,
} from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { gunExtents } from '@/components/gameplay/miniatureAssets/weaponSize';
import {
  HardpointAnchorKind,
  HardpointFacing,
  HEEL_INSET,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { SectionId } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation } from '@/types/construction/CriticalSlotAllocation';

import { meshTree } from '../mounts/checks';
import { lineHits } from './solid';

/** A rectangle across the bore, in the gun's own right and up axes. */
export interface IRectangle {
  readonly x0: number;
  readonly x1: number;
  readonly z0: number;
  readonly z1: number;
}

/** One point of the rear end of a gun, and where the gun starts behind it. */
export interface IBreechPoint {
  readonly x: number;
  readonly z: number;
  readonly rear: number;
  /** How far the armor may stand in front of the seat at this point. */
  readonly allow: number;
}

export interface IGunShape {
  /** The largest width, height and length of the styles, which an extra
   * point there would claim. */
  readonly claim: {
    readonly width: number;
    readonly height: number;
    readonly length: number;
  };
  /** The box of the whole cross section. */
  readonly section: IRectangle;
  /** The cross section itself, each point with where the gun starts there. */
  readonly outline: readonly IBreechPoint[];
  /** The part of it which starts at the seat and must sit in armor. */
  readonly breech: IRectangle;
  readonly breechPoints: readonly IBreechPoint[];
  /** The least of the points' allowances. */
  readonly allow: number;
}

/** The body may reach this share of the gun's length along it, and twice the
 * heel inset at least. Ribbed and slotted armor needs a little more than the
 * quarter which the hand measurements used. */
const BURIED_SHARE = 0.3;
const RAYS = 9;

const probe: ISeatHardpoint = {
  id: 'probe',
  section: SectionId.CENTER_TORSO,
  location: MechLocation.CENTER_TORSO,
  facing: HardpointFacing.FRONT,
  group: MechPartGroup.Upper,
  anchor: {
    kind: HardpointAnchorKind.SEAT,
    seatId: 'probe',
    rest: {
      origin: [0, 0, 0],
      forward: [0, 1, 0],
      up: [0, 0, 1],
      scale: 1,
    },
  },
  extraPoint: { width: 1, height: 1, length: 1 },
};

const union = (a: IRectangle, b: IRectangle): IRectangle => ({
  x0: Math.min(a.x0, b.x0),
  x1: Math.max(a.x1, b.x1),
  z0: Math.min(a.z0, b.z0),
  z1: Math.max(a.z1, b.z1),
});

function levelShape(
  style: ModuleStyle,
  level: MountLevel,
  sizing: IGunSizing,
): Pick<
  IGunShape,
  'section' | 'outline' | 'breech' | 'breechPoints' | 'allow'
> {
  const mesh = seatHardware(probe, [style], level, sizing).weapons.flat();
  const { lo, hi } = groupBounds(mesh, MechPartGroup.Upper);
  const tree = meshTree(mesh);
  const allow = Math.max(2 * HEEL_INSET, BURIED_SHARE * (hi[1] - lo[1]));
  const at = (a: number, b: number, i: number) =>
    a + (b - a) * (0.01 + (0.98 * i) / (RAYS - 1));
  const outline: IBreechPoint[] = [];
  for (let i = 0; i < RAYS; i++)
    for (let j = 0; j < RAYS; j++) {
      const x = at(lo[0], hi[0], i),
        z = at(lo[2], hi[2], j);
      const origin = new Vector3(x, lo[1] - 1, z);
      const hits = lineHits(tree, new Ray(origin, new Vector3(0, 1, 0)));
      if (!hits.length) continue;
      const rear = lo[1] - 1 + Math.min(...hits.map((h) => h.distance));
      outline.push({ x, z, rear, allow });
    }
  // A wider collar which starts in front of the armor is not buried.
  const breechPoints = outline.filter((p) => p.rear <= HEEL_INSET / 2);
  const xs = breechPoints.map((p) => p.x),
    zs = breechPoints.map((p) => p.z);
  return {
    section: { x0: lo[0], x1: hi[0], z0: lo[2], z1: hi[2] },
    breech: {
      x0: Math.min(...xs),
      x1: Math.max(...xs),
      z0: Math.min(...zs),
      z1: Math.max(...zs),
    },
    outline,
    breechPoints,
    allow,
  };
}

/** The shape one point needs to take any of these styles, at both levels. */
export function gunShape(
  styles: readonly ModuleStyle[],
  sizing: IGunSizing,
): IGunShape {
  const all = styles.flatMap((style) =>
    LEVELS.map((level) => levelShape(style, level, sizing)),
  );
  // The app compares a claim with the studio size of a gun.
  const boxes = styles.map((s) => gunExtents(s, MountLevel.Studio, sizing));
  const largest = (axis: 'width' | 'height' | 'length') =>
    Math.ceil(Math.max(...boxes.map((b) => b[axis])) * 1000) / 1000;
  return {
    claim: {
      width: largest('width'),
      height: largest('height'),
      length: largest('length'),
    },
    section: all.map((s) => s.section).reduce(union),
    breech: all.map((s) => s.breech).reduce(union),
    outline: all.flatMap((s) => s.outline),
    breechPoints: all.flatMap((s) => s.breechPoints),
    allow: Math.min(...all.map((s) => s.allow)),
  };
}
