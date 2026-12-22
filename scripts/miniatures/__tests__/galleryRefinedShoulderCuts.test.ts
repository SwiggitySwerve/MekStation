/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { surfaceDigest } from '@/components/gameplay/miniatureAssets/surfaces';
import { LEVELS } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import { pointKey } from '@/components/gameplay/miniatureHierarchy/bodySegmentationClip';
import {
  sectionSubtree,
  SectionId as S,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import { connectedVertices } from '../articulation';
import { galleryCutPlan } from '../gallery/cuts';
import { readGalleryJobs } from '../gallery/inputs';
import { refinedShoulderCuts } from '../gallery/refinedShoulderCuts';
import { readGalleryRoster } from '../gallery/rosters';
import { selectGalleryPrint } from '../gallery/selection';
import { stripMesh } from '../gallery/stripMesh';
import { countOpenSeams } from '../gallery/verifySeams';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

async function selectReference(id: string) {
  const {
    jobs: [job],
    recipes,
    directory,
  } = readGalleryJobs([], [id]);
  const rosters = new Map([[id, await readGalleryRoster(id, C.BIPED)]]);
  return selectGalleryPrint(job, recipes, rosters, directory);
}

// Independent transverse sections just below the visible shoulder joints.
// Below these levels the chest and each hanging arm are distinct regions.
itWithModels.each([
  ['warhammer-whm-6r', 32.25],
  ['archer-arc-2r', 34.6],
  ['thunderbolt-tdr-5s', 34.28],
  ['marauder-mad-3r', 0],
] as const)(
  'leaves no elbow strip on %s after an arm is lost',
  async (id, height) => {
    const print = await selectReference(id);
    for (const level of LEVELS) {
      const source = print[level];
      const body = source.strip.surfaces;
      const cuts = (source.cutPlan ?? galleryCutPlan(body, print.geometry))
        .refined;
      const fitted = refinedShoulderCuts(print.asset.id, body, cuts);
      if (!height) {
        // This print has round shoulder bearings integral to the trunk.
        expect(fitted).toBe(cuts);
        continue;
      }
      expect(refinedShoulderCuts('other', body, cuts)).toBe(cuts);
      expect(refinedShoulderCuts(print.asset.id, body, fitted)).toBe(fitted);
      const { positions: p, indices } = stripMesh(body, G.Upper);
      const low = (v: number) => p[3 * v + 2] < height;
      const root = connectedVertices(p.length / 3, indices, low);
      const vertices = Array.from({ length: p.length / 3 }, (_, i) => i).filter(
        low,
      );
      const left = new Set(vertices.filter((v) => p[3 * v] < 0).map(root));
      const chest = new Set(
        vertices.filter((v) => p[3 * v] > 0 && left.has(root(v))).map(root),
      );
      for (const [sign, arm, torso] of [
        [-1, S.LEFT_UPPER_ARM, S.LEFT_TORSO],
        [1, S.RIGHT_UPPER_ARM, S.RIGHT_TORSO],
      ] as const) {
        const outside = root(
          vertices.reduce((a, b) =>
            sign * p[3 * a] > sign * p[3 * b] ? a : b,
          ),
        );
        const distal = vertices.filter((v) => root(v) === outside);
        const trunk = vertices.filter((v) => chest.has(root(v)));
        expect(chest.has(outside)).toBe(false);
        expect(distal.length).toBeGreaterThan(100);
        expect(trunk.length).toBeGreaterThan(100);
        const lost = sectionSubtree(arm, C.BIPED);
        const remaining = segmentBodySurfaces(body, lost, fitted).surfaces;
        const seen = new Set<string>();
        for (const s of remaining) {
          if (s.group !== G.Upper) continue;
          const v = s.positions;
          for (const j of s.indices)
            seen.add(pointKey(v[3 * j], v[3 * j + 1], v[3 * j + 2]));
        }
        const survives = (j: number) =>
          seen.has(pointKey(p[3 * j], p[3 * j + 1], p[3 * j + 2]));
        expect(distal.filter(survives).length).toBe(0);
        expect(trunk.filter(survives)).toHaveLength(trunk.length);
        expect(
          countOpenSeams(
            body,
            remaining,
            fitted.filter((c) => lost.includes(c.section)),
          ),
        ).toBe(0);
        const cascade = sectionSubtree(torso, C.BIPED);
        expect(
          surfaceDigest(segmentBodySurfaces(body, cascade, fitted).surfaces),
        ).toBe(
          surfaceDigest(segmentBodySurfaces(body, cascade, cuts).surfaces),
        );
      }
    }
  },
  120000,
);

itWithModels(
  'severs the Dervish shoulder at its axle and keeps the hip crowns',
  async () => {
    const print = await selectReference('dervish-dv-6m');
    for (const level of LEVELS) {
      const source = print[level];
      const body = source.strip.surfaces;
      const cuts = (source.cutPlan ?? galleryCutPlan(body, print.geometry))
        .refined;
      const fitted = refinedShoulderCuts(print.asset.id, body, cuts);
      expect(refinedShoulderCuts(print.asset.id, body, fitted)).toBe(fitted);
      const { positions: p } = stripMesh(body, G.Upper);
      for (const [sign, arm, torso] of [
        [-1, S.LEFT_UPPER_ARM, S.LEFT_TORSO],
        [1, S.RIGHT_UPPER_ARM, S.RIGHT_TORSO],
      ] as const) {
        const cascade = sectionSubtree(torso, C.BIPED);
        expect(
          surfaceDigest(segmentBodySurfaces(body, cascade, fitted).surfaces),
        ).toBe(
          surfaceDigest(segmentBodySurfaces(body, cascade, cuts).surfaces),
        );
        const lost = sectionSubtree(arm, C.BIPED);
        const remaining = segmentBodySurfaces(body, lost, fitted).surfaces;
        const { positions: q, indices } = stripMesh(remaining, G.Upper);
        const vertices = [...new Set(indices)];
        // The plate begins at |X| 9.236. Only the 5.28-diameter axle
        // crosses the gap between the chest and that plate above the hip.
        const outside = vertices.filter(
          (v) => q[3 * v + 2] > 29 && sign * q[3 * v] > 9,
        );
        expect(outside.length).toBeGreaterThan(5);
        expect(Math.max(...outside.map((v) => sign * q[3 * v]))).toBeLessThan(
          9.23,
        );
        expect(
          Math.max(
            ...outside.map((v) =>
              Math.hypot(q[3 * v + 1] + 3.924, q[3 * v + 2] - 39.5),
            ),
          ),
        ).toBeLessThan(2.72);
        expect(
          countOpenSeams(
            body,
            remaining,
            fitted.filter((c) => lost.includes(c.section)),
          ),
        ).toBe(0);
        // The hip crowns protrude past the new axle wall. Check every
        // original chest, opposite-arm and waist vertex, including the tips.
        const seen = new Set(
          vertices.map((v) => pointKey(q[3 * v], q[3 * v + 1], q[3 * v + 2])),
        );
        let missing = 0;
        for (let j = 0; j < p.length; j += 3) {
          if (sign * p[j] > 9 && (sign * p[j] > 11.1 || p[j + 2] > 28.3))
            continue;
          if (!seen.has(pointKey(p[j], p[j + 1], p[j + 2]))) missing++;
        }
        expect(missing).toBe(0);
      }
    }
  },
  120000,
);
