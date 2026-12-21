/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { Triangle, Vector3 } from 'three';

import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { surfaceDigest } from '@/components/gameplay/miniatureAssets/surfaces';
import { BodyRegion } from '@/components/gameplay/miniatureAssets/weapons/layout';
import { profileCells } from '@/components/gameplay/miniatureAssets/weapons/podProfile';
import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import {
  applyFrame,
  invertFrame,
} from '@/components/gameplay/miniatureHierarchy/frames';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import type { IStripResult } from '../gallery/types';

import { readGalleryJobs } from '../gallery/inputs';
import { pairedQuadRoof } from '../gallery/quadRoof';
import {
  readGalleryRoster,
  rosterStatus,
  type IGalleryRoster,
} from '../gallery/rosters';
import { galleryPrints } from '../gallery/selection';
import { frontFace, removalShortfall } from '../gallery/stripCandidates';
import { stripMesh } from '../gallery/stripMesh';
import { countOpenSeams } from '../gallery/verifySeams';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

const id = 'scorpion-scp-1n';

async function loadPrint() {
  const {
    jobs: [job],
    recipes,
    directory,
  } = readGalleryJobs([id]);
  const rosters = new Map<string, IGalleryRoster>();
  for (const variant of job.body.variantIds)
    rosters.set(variant, await readGalleryRoster(variant, C.QUAD));
  const print = Array.from(
    galleryPrints(job, recipes, rosters, directory),
  ).find((p) => p.asset.id === id)!;
  return { print, roster: rosters.get(id)! };
}
let cached: ReturnType<typeof loadPrint> | undefined;
const scorpion = () => (cached ??= loadPrint());
const eyes = (s: IStripResult['surfaces']) =>
  surfaceDigest(s.filter((p) => p.material === M.Eye));
const depth = (s: IStripResult['surfaces'], x: number, z: number) =>
  frontFace(stripMesh(s, G.Lower), undefined, x, z, 1).depth;

itWithModels(
  'finds the fused Scorpion PPC on its own right-torso collar and preserves the visor at both resolutions',
  async () => {
    const { print, roster } = await scorpion();
    expect(
      roster.loadout
        .filter((m) => m.location === L.RIGHT_TORSO)
        .map((m) => m.equipmentId),
    ).toEqual(['ppc', 'srm-6']);
    for (const { original, strip, paired, cutPlan } of [
      print.studio,
      print.board,
    ]) {
      const gun = paired.find((p) => !p.openings);
      expect(gun?.axis).toBeDefined();
      expect(gun!.location).toBe(L.RIGHT_TORSO);
      expect(gun!.axis!.frame.origin[1]).toBeCloseTo(16.74, 1);
      expect(gun!.axis!.frame.forward[1]).toBeCloseTo(1, 3);
      expect(gun!.axis!.width).toBeCloseTo(2.37, 1);
      expect(gun!.axis!.reach).toBeGreaterThan(11);
      expect(gun!.axis!.reach).toBeLessThan(12);
      expect(gun!.capTriangles).toBeGreaterThan(0);
      expect(eyes(strip.surfaces)).toEqual(eyes(original));
      const [x, y, z] = gun!.center;
      expect(depth(original, x, z)).toBeGreaterThan(15);
      expect(depth(strip.surfaces, x, z)).toBeCloseTo(y, 3);
      expect(stripMesh(strip.surfaces, G.Lower).shells).toHaveLength(1);
      for (const lost of [
        S.RIGHT_TORSO,
        S.LEFT_TORSO,
        S.HEAD,
        S.FRONT_RIGHT_THIGH,
      ]) {
        const cuts = cutPlan!.refined.filter((c) => c.section === lost);
        const after = segmentBodySurfaces(
          strip.surfaces,
          [lost],
          cuts,
        ).surfaces;
        expect(countOpenSeams(strip.surfaces, after, cuts)).toBe(0);
        if (lost === S.RIGHT_TORSO)
          expect(depth(after, x, z)).toBeLessThan(y - 0.5);
        else expect(depth(after, x, z)).toBeCloseTo(y, 3);
      }
    }
  },
  60000,
);

itWithModels(
  'registers the inclined 1+2+3 Scorpion launcher with the same side as the PPC',
  async () => {
    const { print } = await scorpion();
    for (const { original, strip, paired, cutPlan } of [
      print.studio,
      print.board,
    ]) {
      expect(strip.warnings).toEqual([]);
      const rack = paired.find((p) => p.openings === 6);
      expect(rack?.location).toBe(L.RIGHT_TORSO);
      // The cut still follows the full casting to its feet. Narrowing the
      // launcher insert must not raise that cut into the central pivot.
      const carrier = cutPlan!.refined.find(
        (c) => c.section === S.RIGHT_TORSO && c.plane.normal[2] === 1,
      );
      expect(carrier?.plane.point[2]).toBeCloseTo(16.15, 1);
      expect(rack!.face?.frame.forward[2]).toBeCloseTo(
        Math.sin(Math.PI / 12),
        2,
      );
      expect(rack!.face?.wells).toHaveLength(6);
      for (const well of rack!.face!.wells!)
        expect(well.radius).toBeCloseTo(0.4213, 3);
      const wellHeights = rack!
        .face!.wells!.map((w) => w.z)
        .sort((a, b) => a - b);
      expect(wellHeights[2] - wellHeights[0]).toBeLessThan(0.05);
      expect(wellHeights[4] - wellHeights[3]).toBeLessThan(0.05);
      expect(wellHeights[3] - wellHeights[2]).toBeGreaterThan(0.75);
      expect(wellHeights[5] - wellHeights[4]).toBeGreaterThan(0.75);
      expect(eyes(strip.surfaces)).toEqual(eyes(original));
      const [x, y, z] = rack!.center;
      for (const lost of [S.RIGHT_TORSO, S.LEFT_TORSO, S.HEAD]) {
        const cuts = cutPlan!.refined.filter((c) => c.section === lost);
        const after = segmentBodySurfaces(
          strip.surfaces,
          [lost],
          cuts,
        ).surfaces;
        expect(countOpenSeams(strip.surfaces, after, cuts)).toBe(0);
        if (lost === S.RIGHT_TORSO) {
          expect(depth(after, x, z)).toBeLessThan(y - 0.1);
          expect(stripMesh(after, G.Lower).shells).toHaveLength(1);
        } else expect(depth(after, x, z)).toBeCloseTo(y, 2);
      }
    }
  },
  60000,
);

itWithModels(
  'clears the whole Scorpion tube disc against the artist bezel on stock and custom loads',
  async () => {
    const { print } = await scorpion();
    for (const { strip, paired } of [print.studio, print.board]) {
      const lip = paired.find((p) => p.openings === 6)!.face!;
      const local = invertFrame(lip.frame);
      const mesh = stripMesh(strip.surfaces, G.Lower);
      const points = Array.from(
        { length: mesh.positions.length / 3 },
        (_, i) => {
          const v = 3 * i;
          return new Vector3(
            ...applyFrame(local, [
              mesh.positions[v],
              mesh.positions[v + 1],
              mesh.positions[v + 2],
            ]),
          );
        },
      );
      // Project the actual forward triangles into the firing plane. A
      // center ray alone misses the upper two clipped outer corners.
      const bezel: Triangle[] = [];
      for (let i = 0; i < mesh.indices.length; i += 3) {
        const ring = [0, 1, 2].map((j) => points[mesh.indices[i + j]]);
        if (ring.every((p) => Math.abs(p.y) < 0.005)) {
          const [a, b, c] = ring.map(({ x, z }) => new Vector3(x, 0, z));
          const triangle = new Triangle(a, b, c);
          if (triangle.getArea() > 1e-8) bezel.push(triangle);
        }
      }
      expect(bezel.length).toBeGreaterThan(20);
      for (const [style, count] of [
        ['missile.srm.s1.r6', 6],
        ['missile.lrm.s3.r20', 20],
      ] as const) {
        const grid = profileCells(lip, style, BodyRegion.Torso);
        expect(grid).toHaveLength(count);
        for (const { x, z, radius } of grid) {
          const at = new Vector3(x, 0, z);
          const distance = Math.min(
            ...bezel.map((t) =>
              t.closestPointToPoint(at, new Vector3()).distanceTo(at),
            ),
          );
          expect(radius).toBeGreaterThan(0.2);
          expect(distance).toBeGreaterThan(radius);
        }
      }
    }
  },
  60000,
);

itWithModels(
  'rejects a rear-facing weapon, opposite flank or displaced board aperture without partial roof edits',
  async () => {
    const { print, roster } = await scorpion();
    const status = rosterStatus(roster, false);
    const location = L.RIGHT_TORSO;
    const base = (surfaces: IStripResult['surfaces']): IStripResult => ({
      surfaces,
      removals: [],
      warnings: [0, 6].map((openings) =>
        removalShortfall({ location, openings, rear: false }, 0, 1),
      ),
    });
    const high = base(print.studio.original),
      low = base(print.board.original);
    for (const change of [
      { isRearMounted: true },
      { location: L.LEFT_TORSO },
    ]) {
      for (const i of [0, 1]) {
        const weapons = status.weapons.map((w, j) =>
          i === j ? { ...w, ...change } : w,
        );
        expect(
          pairedQuadRoof(high, low, print.geometry, { ...status, weapons }),
        ).toBeUndefined();
      }
    }
    // Keep both silhouettes recognizable. Shifting only the raised rack
    // must not let it borrow the other print's six wells or contact.
    const changed = low.surfaces.map((s) => ({
      ...s,
      positions: s.positions.map((p, i) =>
        i % 3 === 0 &&
        Math.abs(p) < 3.1 &&
        s.positions[i + 1] < 0 &&
        s.positions[i + 2] > 16.8
          ? p + 0.35
          : p,
      ),
    }));
    expect(
      pairedQuadRoof(high, base(changed), print.geometry, status),
    ).toBeUndefined();
    expect(high.removals).toEqual([]);
    expect(low.removals).toEqual([]);
  },
  60000,
);
