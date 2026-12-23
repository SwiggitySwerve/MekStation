/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { BoxGeometry, Ray, Vector3 } from 'three';

import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type { ModuleStyle } from '@/components/gameplay/miniatureAssets/weapons';

import { seatHardware } from '@/components/gameplay/miniatureAssets/seatHardware';
import { surfaceDigest } from '@/components/gameplay/miniatureAssets/surfaces';
import {
  LEVELS,
  MountLevel,
} from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { IDENTITY_FRAME } from '@/components/gameplay/miniatureHierarchy/frames';
import {
  ChassisSource,
  HardpointAnchorKind,
  HardpointFacing,
  hardpointTableErrors,
  SectionCutMode,
  type ISectionCut,
  type ISeatHardpoint,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import {
  sectionTreeForConfiguration,
  SectionId as S,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import type { IGalleryGeometry, IRemoval } from '../gallery/types';

import { fitPodFaces } from '../gallery/pods';

/** The mech's tonnage sets every gun's size. */
const TONNAGE = 75;
const SIZING = { tonnage: TONNAGE };

const geometry: IGalleryGeometry = {
  configuration: C.BIPED,
  sections: sectionTreeForConfiguration(C.BIPED).map((n) => n.id),
  rigid: false,
  cockpit: [0, 12, 90, 5, 3],
  waist: 55,
};
const cut: ISectionCut = {
  section: S.RIGHT_TORSO,
  group: G.Upper,
  mode: SectionCutMode.CLIP_AND_CAP,
  plane: { point: [1, 0, 0], normal: [1, 0, 0] },
};
const cap = 12;
const body = [G.Upper, G.Lower].map((group) => {
  const box =
    group === G.Upper
      ? new BoxGeometry(11, 6, 20).translate(7, cap - 3, 40)
      : new BoxGeometry(5, 5, 20).translate(0, 0, 10);
  return {
    group,
    material: M.Frame,
    positions: Float32Array.from(box.getAttribute('position').array),
    normals: Float32Array.from(box.getAttribute('normal').array),
    indices: Uint32Array.from(box.getIndex()!.array),
  };
});

// The setback varies separately from the visible plate thickness.
function panel(scale = 1, patch: Partial<IRemoval> = {}) {
  const seat: ISeatHardpoint = {
    id: 'rt-front',
    location: L.RIGHT_TORSO,
    section: S.RIGHT_TORSO,
    group: G.Upper,
    facing: HardpointFacing.FRONT,
    customOnly: true,
    collarFront: 1,
    anchor: {
      kind: HardpointAnchorKind.SEAT,
      seatId: 'rt-front',
      rest: {
        ...IDENTITY_FRAME,
        scale,
        origin: [7, cap - 0.52 * scale, 40],
      },
    },
  };
  const root: IRemoval = {
    location: seat.location,
    rear: false,
    center: [7, cap, 40],
    width: 4.85 * scale,
    height: 6.24 * scale,
    reach: 0.814 * scale,
    openings: 6,
    removedTriangles: 88,
    capTriangles: 12,
    kind: 'trim',
    ...patch,
  };
  const [fitted] = fitPodFaces(body, geometry, [cut], [root], [seat]);
  expect(fitted.podFace).toBeDefined();
  return fitted;
}

function mesh(seat: ISeatHardpoint, style: ModuleStyle, level: MountLevel) {
  return seatHardware(seat, [style], level, SIZING).weapons[0];
}

// Measure the real dark well floor and the outermost point on its perimeter.
function floor(mesh: IMiniatureSurface[]) {
  const { positions: p } = mesh.find((s) => s.material === M.Frame)!;
  let right = 0;
  for (let i = 3; i < p.length; i += 3) {
    if (
      p[i + 1] > p[right + 1] ||
      (p[i + 1] === p[right + 1] && p[i] > p[right])
    )
      right = i;
  }
  return new Vector3().fromArray(p, right);
}
function visibleAt(mesh: IMiniatureSurface[], x: number, z: number) {
  const ray = new Ray(new Vector3(x, 30, z), new Vector3(0, -1, 0));
  const a = new Vector3(),
    b = new Vector3(),
    c = new Vector3(),
    hit = new Vector3();
  let top = -Infinity;
  for (const { positions: p, indices: ix } of mesh)
    for (let i = 0; i < ix.length; i += 3) {
      if (
        ray.intersectTriangle(
          a.fromArray(p, 3 * ix[i]),
          b.fromArray(p, 3 * ix[i + 1]),
          c.fromArray(p, 3 * ix[i + 2]),
          false,
          hit,
        )
      )
        top = Math.max(top, hit.y);
    }
  return top;
}
function mouth(mesh: IMiniatureSurface[], front: number) {
  const { positions: p } = mesh.find((s) => s.material === M.Weapon)!;
  const points: number[] = [];
  for (let i = 0; i < p.length; i += 3)
    if (p[i + 1] >= front - 1e-5) points.push(p[i], p[i + 1], p[i + 2]);
  expect(points.length).toBeGreaterThan(0);
  return points;
}

it.each(LEVELS)(
  'keeps the real cap behind a large replacement pair at %s without moving its rim',
  (level) => {
    for (const scale of [0.65, 1.2, 1.6]) {
      const seat = panel(scale),
        uncapped = panel(scale, { capTriangles: 0 });
      for (const style of ['streak.srm.s1.r2', 'missile.srm.s1.r2'] as const) {
        const original = mesh(uncapped, style, level),
          fitted = mesh(seat, style, level);
        const center = (m: IMiniatureSurface[]) =>
          visibleAt(m, 7, 40 + 1.49 * scale);
        expect(center(original)).toBeLessThan(cap);
        expect(center(fitted)).toBeGreaterThan(cap);
        expect(center(fitted)).toBeLessThan(cap + 0.05);
        const front = cap + 0.814 * scale;
        // Preserve the studio bevel too. Smoothing it into the front creates a visible crease.
        const rim = level === MountLevel.Studio ? front - 0.2 * scale : front;
        expect(mouth(fitted, rim)).toEqual(mouth(original, rim));
      }
    }
  },
);

it('clears the narrow steel return outside an already clear board floor', () => {
  const seat = panel(),
    uncapped = panel(1, { kind: 'shell', capTriangles: 0 });
  for (const style of ['missile.srm.s1.r4', 'streak.srm.s1.r4'] as const) {
    const original = mesh(uncapped, style, MountLevel.Board);
    const fitted = mesh(seat, style, MountLevel.Board);
    const edge = floor(original);
    expect(edge.y).toBeGreaterThan(cap);
    const depth = (m: IMiniatureSurface[]) =>
      visibleAt(m, edge.x + 0.00015, edge.z);
    expect(depth(original)).toBeLessThan(cap);
    expect(depth(fitted)).toBeGreaterThan(cap);
    expect(mouth(fitted, 12.814)).toEqual(mouth(original, 12.814));
    expect(surfaceDigest(mesh(seat, style, MountLevel.Studio))).toBe(
      surfaceDigest(mesh(uncapped, style, MountLevel.Studio)),
    );
  }
});

it.each(LEVELS)(
  'preserves clear racks, empty covers, uncapped plates and guns at %s',
  (level) => {
    const seat = panel(),
      uncapped = panel(1, { capTriangles: 0 }),
      shell = panel(1, { kind: 'shell' });
    expect(uncapped).toEqual(shell);
    for (const styles of [[], ['missile.srm.s1.r6'], ['laser.s1']] as const) {
      const digest = (s: ISeatHardpoint) => {
        const h = seatHardware(s, styles, level, SIZING);
        return surfaceDigest([...h.supports, ...h.weapons.flat()]);
      };
      expect(digest(seat)).toBe(digest(uncapped));
    }
    const deep = { reach: 2 };
    const hash = (s: ISeatHardpoint) =>
      surfaceDigest(mesh(s, 'missile.srm.s1.r2', level));
    expect(hash(panel(1, deep))).toBe(
      hash(panel(1, { ...deep, capTriangles: 0 })),
    );
  },
);

it('permits the cap marker only on a matching, backed, plain gallery trim', () => {
  const seat = panel(),
    face = seat.podFace!,
    backing = seat.emptyCover!;
  const check = (
    podFace: unknown,
    emptyCover: unknown = backing,
    source = ChassisSource.GALLERY_CANDIDATE,
  ) =>
    hardpointTableErrors({
      version: 1,
      sections: geometry.sections,
      configuration: C.BIPED,
      chassisId: 'test',
      source,
      joints: [],
      hardpoints: [{ ...seat, podFace, emptyCover }],
      sectionCuts: [cut],
    });
  expect(face).toMatchObject({ cutCap: true });
  expect(check(face)).toEqual([]);
  for (const errors of [
    check({ ...face, cutCap: false }),
    check({ ...face, profile: { outline: [] } }),
    check(face, { ...backing, retainDoor: true }),
    check(face, { ...backing, width: backing.width + 1 }),
    check(face, { ...backing, depth: 2 * face.front }),
    check(face, backing, ChassisSource.PREPARED_BODY),
  ])
    expect(errors).toEqual(
      expect.arrayContaining([expect.stringMatching(/cutCap/)]),
    );
});
