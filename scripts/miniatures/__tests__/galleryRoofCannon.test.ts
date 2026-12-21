/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { BoxGeometry } from 'three';

import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type { FrameVec3 } from '@/components/gameplay/miniatureHierarchy/frames';
import type { IMiniatureMount } from '@/components/gameplay/miniatureWorkshop/loadout/types';

import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { surfaceDigest } from '@/components/gameplay/miniatureAssets/surfaces';
import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import { pointKey } from '@/components/gameplay/miniatureHierarchy/bodySegmentationClip';
import { IDENTITY_FRAME } from '@/components/gameplay/miniatureHierarchy/frames';
import {
  SectionCutMode as Mode,
  type ISectionCut,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import {
  SectionId as S,
  sectionSubtree,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import type { IRemoval } from '../gallery/types';

import { fitGalleryCuts, refineGalleryCuts } from '../gallery/cuts';
import { readGalleryJobs } from '../gallery/inputs';
import { registerRaisedRacks } from '../gallery/raisedRacks';
import { readGalleryRoster, type IGalleryRoster } from '../gallery/rosters';
import { selectGalleryPrint } from '../gallery/selection';
import { stripMesh } from '../gallery/stripMesh';
import { countOpenSeams } from '../gallery/verifySeams';
import { area2 } from '../mounts/trimPieces';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

function box(
  at: FrameVec3,
  size: FrameVec3,
  material = M.Armor,
): IMiniatureSurface {
  const g = new BoxGeometry(...size).translate(...at);
  return {
    group: G.Upper,
    material,
    positions: Float32Array.from(g.getAttribute('position').array),
    normals: Float32Array.from(g.getAttribute('normal').array),
    indices: Uint32Array.from(g.getIndex()!.array),
  };
}
const walls = [
  [S.LEFT_TORSO, -4.25],
  [S.RIGHT_TORSO, 4.25],
  [S.LEFT_UPPER_ARM, -7.8],
  [S.RIGHT_UPPER_ARM, 7.8],
] as const;
const cuts: ISectionCut[] = [
  {
    section: S.HEAD,
    group: G.Upper,
    mode: Mode.CLIP_AND_CAP,
    clipBounds: true,
    plane: { point: [0, 6.2, 0], normal: [0, 1, 0] },
    bounds: { lo: [-2.5, -8, 30], hi: [2.5, 8, 38] },
  },
  ...walls.map(
    ([section, x]): ISectionCut => ({
      section,
      group: G.Upper,
      mode: Mode.CLIP_AND_CAP,
      plane: { point: [x, 0, 0], normal: [Math.sign(x), 0, 0] },
    }),
  ),
];
const gun: IMiniatureMount = {
  instanceId: 'gun',
  location: L.CENTER_TORSO,
  equipmentId: 'uac-20',
  name: 'Ultra AC/20',
  isRearMounted: false,
};
const root: IRemoval = {
  kind: 'shell',
  location: L.CENTER_TORSO,
  rear: false,
  center: [-4, 1.5, 45],
  width: 3,
  height: 2,
  reach: 4,
  removedTriangles: 84,
  capTriangles: 0,
  axis: {
    frame: { ...IDENTITY_FRAME, origin: [-4, 5.5, 45] },
    width: 3,
    height: 2,
    reach: 4,
  },
};
const core = [
  box([0, 0, 32.5], [14, 14, 17]),
  box([0, 7, 34], [3, 1, 1], M.Eye),
  ...[-1, 1].flatMap((sign) => [
    box([sign * 5, 0, 24], [6, 4, 6], M.Frame),
    box([sign * 7, 3, 33], [4, 4, 4], M.Trim),
  ]),
];
const bearing = box([-5, -4, 41], [6, 4, 4]);
const receiver = box([-5, -3, 45], [12, 6, 6]);
const socket = box([-4, 0.5, 45], [4, 2, 3]);
const source = [...core, bearing, receiver, socket];
const fit = (body = source, paired = [root], mounts = [gun], plan = cuts) =>
  registerRaisedRacks(body, plan, paired, C.BIPED, mounts);

// A bounded cut may subdivide a face outside the removed volume. Check
// original vertices and surface area independently of triangle indices.
function hardware(
  body: readonly IMiniatureSurface[],
  high: number,
  low: number,
) {
  const { shells, positions: p, indices } = stripMesh(body, G.Upper);
  const points = new Set<string>();
  let area = 0;
  for (const s of shells) {
    if (s.lo[2] <= high && s.hi[2] >= low) continue;
    for (const t of s.triangles) {
      const a = indices[3 * t],
        b = indices[3 * t + 1],
        c = indices[3 * t + 2];
      area += area2(p, a, b, c) / 2;
      for (const i of [a, b, c])
        points.add(pointKey(p[3 * i], p[3 * i + 1], p[3 * i + 2]));
    }
  }
  return { points, area };
}

function intact(
  body: readonly IMiniatureSurface[],
  revised: readonly ISectionCut[],
  high: number,
  low: number,
) {
  const expected = hardware(body, high, low);
  expect(expected.points.size).toBeGreaterThan(0);
  for (const [id] of walls) {
    const omitted = sectionSubtree(id, C.BIPED);
    const run = segmentBodySurfaces(body, omitted, revised);
    expect(run.removedTriangles).toBeGreaterThan(0);
    expect(run.surfaces.some((s) => s.material === M.Eye)).toBe(true);
    expect(
      countOpenSeams(
        body,
        run.surfaces,
        revised.filter((c) => omitted.includes(c.section)),
      ),
    ).toBe(0);
    const actual = hardware(run.surfaces, high, low);
    expect(
      [...expected.points].filter((p) => !actual.points.has(p)),
    ).toHaveLength(0);
    expect(actual.area).toBeCloseTo(expected.area, 3);
  }
}

describe('an offset roof cannon owned by the center torso', () => {
  it('retains the socket, receiver, bearing and hip fairings on both torso and arm losses', () => {
    const hash = surfaceDigest(source);
    const revised = fit();
    intact(source, revised, 38, 28);
    expect(revised[0]).toBe(cuts[0]);
    expect(surfaceDigest(source)).toBe(hash);
    expect(registerRaisedRacks(source, revised, [root], C.BIPED, [gun])).toBe(
      revised,
    );
  });
  it('requires a single measured center bore and its actual support', () => {
    for (const other of [
      { ...gun, location: L.LEFT_TORSO },
      { ...gun, isRearMounted: true },
    ])
      expect(fit(source, [root], [other])).toBe(cuts);
    expect(fit(source, [root], [gun, gun])).toBe(cuts);
    expect(fit(source, [root, root])).toBe(cuts);
    for (const invalid of [
      { ...root, axis: undefined },
      { ...root, rear: true },
      { ...root, location: L.LEFT_TORSO },
      { ...root, center: [-4, 2, 45] as const },
    ])
      expect(fit(source, [invalid])).toBe(cuts);
    for (const body of [
      [...core, receiver, socket],
      [...core, bearing, { ...receiver, material: M.Helmet }, socket],
      [...source, box([5, 3, 41.5], [3, 3, 3])],
    ])
      expect(fit(body)).toBe(cuts);
    const distal = [...cuts, { ...cuts[3], section: S.LEFT_FOREARM }];
    expect(fit(source, [root], [gun], distal)).toBe(distal);
  });
});

itWithModels(
  'retains all the Blitzkrieg 3F roof and hip hardware on both artist meshes',
  async () => {
    const {
      jobs: [job],
      recipes,
      directory,
    } = readGalleryJobs(['blitzkrieg-btz-3f']);
    const rosters = new Map<string, IGalleryRoster>();
    for (const id of job.body.variantIds)
      rosters.set(id, await readGalleryRoster(id, C.BIPED));
    const pick = selectGalleryPrint(job, recipes, rosters, directory);
    expect(pick.stockId).toBe('blitzkrieg-btz-3f');
    for (const { strip, paired } of [pick.board, pick.studio]) {
      const body = strip.surfaces;
      const original = refineGalleryCuts(
        body,
        pick.geometry,
        fitGalleryCuts(body, pick.geometry),
      );
      const updated = registerRaisedRacks(
        body,
        original,
        paired,
        C.BIPED,
        rosters.get(pick.stockId)!.loadout,
      );
      intact(body, updated, 38.9, 28.3);
      expect(updated.filter((c) => c.group === G.Lower)).toEqual(
        original.filter((c) => c.group === G.Lower),
      );
    }
  },
  30000,
);
