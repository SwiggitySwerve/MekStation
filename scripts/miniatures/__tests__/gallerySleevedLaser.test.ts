/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { BoxGeometry } from 'three';

import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type { FrameVec3 } from '@/components/gameplay/miniatureHierarchy/frames';
import type { IMiniatureMount } from '@/components/gameplay/miniatureWorkshop/loadout/types';

import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { surfaceDigest } from '@/components/gameplay/miniatureAssets/surfaces';
import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import { IDENTITY_FRAME } from '@/components/gameplay/miniatureHierarchy/frames';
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

import { pairedBarrel } from '../gallery/barrels';
import { registerTorsoCollars } from '../gallery/collarBounds';
import { galleryCutPlan } from '../gallery/cuts';
import { readGalleryJobs } from '../gallery/inputs';
import { readGalleryRoster, type IGalleryRoster } from '../gallery/rosters';
import { selectGalleryPrint } from '../gallery/selection';
import { sleeveWall } from '../gallery/sleeveWall';
import { stripGalleryWeapons } from '../gallery/strip';
import { frontFace, removalShortfall } from '../gallery/stripCandidates';
import { stripMesh, StripEdits } from '../gallery/stripMesh';
import { countOpenSeams } from '../gallery/verifySeams';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

function box(
  at: FrameVec3,
  size: FrameVec3,
  material = M.Armor,
  group = G.Upper,
): IMiniatureSurface {
  const g = new BoxGeometry(...size).translate(...at);
  return {
    group,
    material,
    positions: Float32Array.from(g.getAttribute('position').array),
    normals: Float32Array.from(g.getAttribute('normal').array),
    indices: Uint32Array.from(g.getIndex()!.array),
  };
}

it('moves matching flanks only with a measured socket and a clear connection across the waist', () => {
  const hull = box([0, 0, 32], [16, 6, 16], M.Eye);
  const pin = box([0, -1, 25.5], [6, 6, 3], M.Frame);
  const pelvis = box([0, 0, 22], [10, 12, 5], M.Frame, G.Lower);
  const left = box([-6, 3.5, 29], [2, 4, 2]),
    right = box([6, 3.5, 29], [2, 4, 2]);
  const body = [hull, pin, left, right, pelvis];
  const gun = (x: number): IRemoval => ({
    location: x < 0 ? L.LEFT_TORSO : L.RIGHT_TORSO,
    rear: false,
    kind: 'shell',
    center: [x, 5.5, 29],
    width: 1.5,
    height: 1.5,
    removedTriangles: 60,
    capTriangles: 0,
    axis: {
      frame: { ...IDENTITY_FRAME, origin: [x, 5.7, 29] },
      width: 1,
      height: 1,
      reach: 0.2,
    },
  });
  const pair = [gun(-6), gun(6)] as const;
  expect(sleeveWall(body, pair, 33)).toBeCloseTo(3.05);
  const strut = box([3, 1, 31], [1, 7, 1]);
  for (const other of [
    body.slice(0, -1),
    body.filter((s) => s !== pin),
    [...body, strut],
    [hull, pin, { ...left, material: M.Helmet }, right, pelvis],
  ]) {
    expect(sleeveWall(other, pair, 33)).toBeUndefined();
  }
  expect(sleeveWall(body, [gun(-5.9), gun(4)], 33)).toBeUndefined();
  expect(
    sleeveWall(body, [gun(-6), { ...gun(6), axis: undefined }], 33),
  ).toBeUndefined();
});

const id = 'kheper-khp-7r';
async function loadPrint() {
  const {
    jobs: [job],
    recipes,
    directory,
  } = readGalleryJobs([id]);
  const rosters = new Map<string, IGalleryRoster>();
  for (const variant of job.body.variantIds)
    rosters.set(variant, await readGalleryRoster(variant, C.BIPED));
  return selectGalleryPrint(job, recipes, rosters, directory);
}
let cached: ReturnType<typeof loadPrint> | undefined;
const print = () => (cached ??= loadPrint());

itWithModels(
  'removes only the recessed left laser inside the lower chest sleeve on both Kheper meshes',
  async () => {
    const { board, studio, score } = await print();
    const low = board.strip.removals.find((r) => r.location === L.LEFT_TORSO);
    const high = studio.strip.removals.find((r) => r.location === L.LEFT_TORSO);
    expect(low).toBeDefined();
    expect(high).toBeDefined();
    const axis = pairedBarrel(low!, high!)!;
    expect(axis).toBeDefined();
    expect(axis.frame.origin[0]).toBeCloseTo(-6.3984, 3);
    expect(axis.frame.origin[2]).toBeCloseTo(28.8876, 3);
    expect(axis.frame.forward[2]).toBeCloseTo(-0.0868, 3);
    expect(axis.reach).toBeCloseTo(0.2761, 3);
    expect(score.paired).toBeGreaterThanOrEqual(4);
    for (const { original, strip, paired } of [board, studio]) {
      const raw = stripMesh(original, G.Upper);
      const [x, , z] = axis.frame.origin;
      const lens = raw.shells[frontFace(raw, undefined, x, z, 1).shell!];
      const measured = paired.find((r) => r.location === L.LEFT_TORSO)!;
      expect(measured.axis).toEqual(axis);
      expect(measured.removedTriangles).toBe(lens.triangles.length);
      const bare = stripMesh(strip.surfaces, G.Upper);
      const port = bare.shells[frontFace(bare, undefined, x, z, 1).shell!];
      expect(port.lo[0]).toBeCloseTo(-7.227, 2);
      expect(port.hi[0]).toBeCloseTo(-4.927, 2);
      expect(strip.warnings).not.toContain(
        removalShortfall({ location: L.LEFT_TORSO, rear: false }, 0, 1),
      );
      expect(strip.surfaces.filter((s) => s.material === M.Eye)).toEqual(
        original.filter((s) => s.material === M.Eye),
      );
    }
  },
  30000,
);

itWithModels(
  'takes the entire chest plate and its sleeve on each torso loss, preserving visor and waist bearing',
  async () => {
    const { board, studio, geometry } = await print();
    for (const { strip, paired } of [board, studio]) {
      const body = strip.surfaces;
      const plan = galleryCutPlan(body, geometry).refined;
      const cuts = registerTorsoCollars(body, plan, paired, C.BIPED);
      const mesh = stripMesh(body, G.Upper);
      const pivot = mesh.shells.find(
        (s) => s.lo[0] < -3 && s.hi[0] > 3 && s.hi[2] < 27.3,
      )!;
      expect(pivot).toBeDefined();
      for (const [section, sign, side] of [
        [S.LEFT_TORSO, -1, L.LEFT_TORSO],
        [S.RIGHT_TORSO, 1, L.RIGHT_TORSO],
      ] as const) {
        const lost = sectionSubtree(section, C.BIPED);
        const after = segmentBodySurfaces(body, lost, cuts).surfaces;
        const retained = stripMesh(after, G.Upper);
        // Both chambers sit outside the central pivot. The wrist and
        // shoulder should not be the only geometry to disappear.
        const edge = Math.max(
          ...retained.shells.map((s) => (sign < 0 ? -s.lo[0] : s.hi[0])),
        );
        expect(edge).toBeLessThan(3.85);
        expect(
          retained.shells.some(
            (s) => s.lo[0] === pivot.lo[0] && s.hi[0] === pivot.hi[0],
          ),
        ).toBe(true);
        expect(after.some((s) => s.material === M.Eye)).toBe(true);
        expect(
          countOpenSeams(
            body,
            after,
            cuts.filter((c) => lost.includes(c.section)),
          ),
        ).toBe(0);
        const other = paired.find(
          (r) =>
            r.location ===
            (side === L.LEFT_TORSO ? L.RIGHT_TORSO : L.LEFT_TORSO),
        )!;
        const [x, y, z] = other.center;
        expect(frontFace(retained, undefined, x, z, 1).depth).toBeCloseTo(y, 4);
      }
    }
  },
  30000,
);

itWithModels(
  'leaves the recessed insert alone with an incompatible roster or a protected sleeve',
  async () => {
    const { board, stock, geometry } = await print();
    const loadout = stock.find((s) => s.id === id)!.roster.loadout;
    const laser = loadout.find(
      (m) => m.location === L.LEFT_TORSO && m.equipmentId === 'er-medium-laser',
    )!;
    const actual = board.original,
      hash = surfaceDigest(actual);
    const unresolved = (roster: readonly IMiniatureMount[], body = actual) => {
      const strip = stripGalleryWeapons(body, geometry, roster);
      expect(strip.removals.filter((r) => r.location === L.LEFT_TORSO)).toEqual(
        [],
      );
    };
    for (const replace of [
      { ...laser, isRearMounted: true },
      { ...laser, name: 'Gauss Rifle', equipmentId: 'gauss-rifle' },
    ]) {
      unresolved(loadout.map((m) => (m === laser ? replace : m)));
    }
    unresolved([...loadout, { ...laser, instanceId: 'another' }]);
    const mesh = stripMesh(actual, G.Upper);
    const sleeve = mesh.shells.find((s) => Math.abs(s.hi[0] + 4.927) < 0.001)!;
    const edits = new StripEdits(mesh);
    expect(edits.remove(sleeve.triangles)).toBe(true);
    const repainted = edits
      .removed(actual)
      .map((s) => ({ ...s, material: M.Helmet }));
    unresolved(loadout, [...edits.apply(actual), ...repainted]);
    expect(surfaceDigest(actual)).toBe(hash);
  },
  30000,
);
