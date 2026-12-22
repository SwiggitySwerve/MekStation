/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { surfaceDigest } from '@/components/gameplay/miniatureAssets/surfaces';
import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import { applyFrame } from '@/components/gameplay/miniatureHierarchy/frames';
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

import type { IStripResult } from '../gallery/types';

import { readGalleryJobs } from '../gallery/inputs';
import { pairedRoofBattery } from '../gallery/roofBattery';
import {
  readGalleryRoster,
  rosterStatus,
  type IGalleryRoster,
} from '../gallery/rosters';
import { selectGalleryPrint } from '../gallery/selection';
import { stripGalleryWeapons } from '../gallery/strip';
import { frontFace } from '../gallery/stripCandidates';
import { stripMesh } from '../gallery/stripMesh';
import { countOpenSeams } from '../gallery/verifySeams';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

const id = 'omega-shp-4x';

async function loadPrint() {
  const {
    jobs: [job],
    recipes,
    directory,
  } = readGalleryJobs([id]);
  const rosters = new Map<string, IGalleryRoster>();
  for (const variant of job.body.variantIds)
    rosters.set(variant, await readGalleryRoster(variant, C.BIPED));
  const print = selectGalleryPrint(job, recipes, rosters, directory);
  return { print, roster: rosters.get(id)! };
}
let cached: ReturnType<typeof loadPrint> | undefined;
const omega = () => (cached ??= loadPrint());
const glass = (s: IStripResult['surfaces']) =>
  surfaceDigest(s.filter((p) => p.material === M.Eye));

// Independent observations in the converted pose. The center gun slopes
// down, both arms turn in and neither shoulder matches the center pitch.
const observed = [
  [L.CENTER_TORSO, -0.007, 11.575, 26.747, 0, -0.085, 6.43],
  [L.LEFT_TORSO, -8.093, 14.598, 25.451, 0.007, -0.039, 6.43],
  [L.RIGHT_TORSO, 8.239, 14.505, 26.328, 0.001, 0.005, 6.43],
  [L.LEFT_ARM, -7.375, 27.893, 12.005, 0.144, -0.006, 5.75],
  [L.RIGHT_ARM, 8.824, 28.91, 12.499, -0.098, 0.006, 5.75],
] as const;

itWithModels(
  'matches all five Omega bores to their printed mounts without certifying an unlabeled model',
  async () => {
    const { print } = await omega();
    expect(print.asset.id).toBe('omega-standard');
    expect(print.score.identified).toBe(false);
    expect(print.score.paired).toBe(5);
    for (const { original, strip, paired } of [print.studio, print.board]) {
      expect(strip.warnings).toEqual([]);
      expect(paired).toHaveLength(5);
      const before = stripMesh(original, G.Upper),
        after = stripMesh(strip.surfaces, G.Upper);
      expect(before.shells).toHaveLength(38);
      expect(after.shells).toHaveLength(25);
      expect(glass(strip.surfaces)).toBe(glass(original));
      expect(
        strip.removals.reduce((sum, r) => sum + r.removedTriangles, 0),
      ).toBe((before.indices.length - after.indices.length) / 3);
      for (const [location, x, y, z, dx, dz, reach] of observed) {
        const root = paired.find((r) => r.location === location)!;
        expect(root?.axis).toBeDefined();
        const axis = root.axis!;
        const { origin, forward } = axis.frame;
        expect(
          Math.hypot(origin[0] - x, origin[1] - y, origin[2] - z),
        ).toBeLessThan(0.025);
        expect(Math.hypot(forward[0] - dx, forward[2] - dz)).toBeLessThan(
          0.012,
        );
        expect(forward[1]).toBeGreaterThan(0.98);
        expect(axis.reach).toBeCloseTo(reach, 1);
        expect(axis.width).toBeCloseTo(reach > 6 ? 1.31 : 1.08, 1);
        const [rx, ry, rz] = applyFrame(axis.frame, [0, -axis.reach, 0]);
        expect(
          Math.abs(frontFace(after, undefined, rx, rz, 1).depth - ry),
        ).toBeLessThan(0.04);
        expect(frontFace(before, undefined, rx, rz, 1).depth).toBeGreaterThan(
          ry + 0.2,
        );
      }
    }
  },
  60000,
);

itWithModels(
  'drops only the damaged Omega weapon supports in actual side, forearm and head losses',
  async () => {
    const { print } = await omega();
    for (const { strip, paired, cutPlan } of [print.studio, print.board]) {
      expect(cutPlan).toBeDefined();
      for (const [section, gone, remaining] of [
        [S.LEFT_FOREARM, [L.LEFT_ARM], 23],
        [S.RIGHT_FOREARM, [L.RIGHT_ARM], 23],
        [S.LEFT_UPPER_ARM, [L.LEFT_ARM], 21],
        [S.RIGHT_UPPER_ARM, [L.RIGHT_ARM], 21],
        [S.LEFT_TORSO, [L.LEFT_ARM, L.LEFT_TORSO], 17],
        [S.RIGHT_TORSO, [L.RIGHT_ARM, L.RIGHT_TORSO], 17],
        [S.HEAD, [], 23],
      ] as const) {
        const omitted = sectionSubtree(section, C.BIPED);
        const cuts = cutPlan!.refined.filter((c) =>
          omitted.includes(c.section),
        );
        const loss = segmentBodySurfaces(strip.surfaces, omitted, cuts);
        expect(loss.removedTriangles).toBeGreaterThan(0);
        expect(countOpenSeams(strip.surfaces, loss.surfaces, cuts)).toBe(0);
        const after = stripMesh(loss.surfaces, G.Upper);
        expect(after.shells).toHaveLength(remaining);
        for (const root of paired) {
          const [x, y, z] = root.center;
          const depth = frontFace(after, undefined, x, z, 1).depth;
          if (gone.some((g) => g === root.location))
            expect(depth).toBeLessThan(y - 0.5);
          else expect(depth).toBeCloseTo(y, 3);
        }
      }
    }
  },
  60000,
);

itWithModels(
  'declines rear guns and a shifted board sleeve without accepting partial removals',
  async () => {
    const { print, roster } = await omega();
    const status = rosterStatus(roster, false);
    const strip = (s: IStripResult['surfaces']) =>
      stripGalleryWeapons(s, print.geometry, roster.loadout);
    const high = strip(print.studio.original),
      low = strip(print.board.original);
    expect(pairedRoofBattery(high, low, print.geometry, status)).toBeDefined();
    for (const location of [L.CENTER_TORSO, L.LEFT_ARM]) {
      const weapons = status.weapons.map((w) =>
        w.location === location ? { ...w, isRearMounted: true } : w,
      );
      expect(
        pairedRoofBattery(high, low, print.geometry, { ...status, weapons }),
      ).toBeUndefined();
    }
    const shifted = low.surfaces.map((s) => ({
      ...s,
      positions: s.positions.map((v, i) =>
        i % 3 === 0 &&
        Math.abs(v) < 1 &&
        s.positions[i + 1] > 6 &&
        s.positions[i + 2] > 26
          ? v + 0.4
          : v,
      ),
    }));
    expect(
      pairedRoofBattery(
        high,
        { ...low, surfaces: shifted },
        print.geometry,
        status,
      ),
    ).toBeUndefined();
    expect(high.removals).toEqual([]);
    expect(low.removals).toEqual([]);
  },
  60000,
);
