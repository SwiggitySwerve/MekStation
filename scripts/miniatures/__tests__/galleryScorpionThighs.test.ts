/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { surfaceDigest } from '@/components/gameplay/miniatureAssets/surfaces';
import { MountLevel } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import { pointKey } from '@/components/gameplay/miniatureHierarchy/bodySegmentationClip';
import {
  sectionSubtree,
  SectionId as S,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import { readGalleryJobs } from '../gallery/inputs';
import { measureLevel } from '../gallery/measure';
import { readGalleryRoster } from '../gallery/rosters';
import { withScorpionReceiver } from '../gallery/scorpionReceiver';
import { selectGalleryPrint } from '../gallery/selection';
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
  } = readGalleryJobs([], [id]);
  const roster = await readGalleryRoster(id, C.QUAD);
  const print = selectGalleryPrint(
    job,
    recipes,
    new Map([[id, roster]]),
    directory,
  );
  return { print, body: job.body };
}
let cached: ReturnType<typeof loadPrint> | undefined;
const scorpion = () => (cached ??= loadPrint());

const corners = [
  [S.FRONT_LEFT_THIGH, -1, 1, 'fll-front', -13.0468],
  [S.FRONT_RIGHT_THIGH, 1, 1, 'frl-front', 16.4504],
  [S.REAR_LEFT_THIGH, -1, -1, 'rll-front', -15.64],
  [S.REAR_RIGHT_THIGH, 1, -1, 'rrl-front', 23.4195],
] as const;

// Above the Scorpion deck, each outside corner is occupied only by
// one raised leg. Use artist vertices independent of the fitted planes.
function joints(mesh: readonly IMiniatureSurface[]) {
  const regions = corners.map(() => new Set<string>());
  for (const { positions: p, indices } of mesh)
    for (const v of indices) {
      const x = p[3 * v],
        y = p[3 * v + 1],
        z = p[3 * v + 2];
      if (z <= 18 || Math.abs(x) <= 5 || Math.abs(y) <= 8) continue;
      const i = corners.findIndex(
        ([, side, end]) => x * side > 0 && y * end > 0,
      );
      regions[i].add(pointKey(x, y, z));
    }
  return regions;
}

itWithModels(
  'severs each whole Scorpion leg at its hip without cutting the other three or shifting sockets',
  async () => {
    const { print, body } = await scorpion();
    const { asset, geometry, stockId, stock } = print;
    const loadouts = stock.map((s) => s.roster.loadout);
    let reference;
    for (const level of [MountLevel.Studio, MountLevel.Board]) {
      const { record, surfaces, stockIssues } = await measureLevel(
        { asset, geometry, stockId, body, loadouts, views: false },
        level,
        print[level],
        reference,
      );
      expect(stockIssues).toEqual([[]]);
      expect(record.sectionIssues).toEqual([]);
      expect(record.probeIssues).toEqual([]);
      const { hardpoints, sectionCuts: cuts = [] } = record.table;
      reference = hardpoints;
      const previous = print[level].cutPlan!.refined;
      const before = joints(surfaces);
      for (const [i, [thigh, , , seat, x]] of corners.entries()) {
        expect(before[i].size).toBeGreaterThan(50);
        expect(
          hardpoints.find((s) => s.id === seat)!.anchor.rest.origin[0],
        ).toBeCloseTo(x, 3);
        const chain = sectionSubtree(thigh, C.QUAD);
        const legacy = segmentBodySurfaces(surfaces, chain, previous).surfaces;
        expect(joints(legacy)[i]).toEqual(before[i]);
        const affected = cuts.filter((c) => chain.includes(c.section));
        expect(affected).toHaveLength(3);
        const after = segmentBodySurfaces(surfaces, chain, cuts).surfaces;
        const remaining = joints(after);
        expect(remaining[i].size).toBe(0);
        for (const other of before.keys())
          if (other !== i) expect(remaining[other]).toEqual(before[other]);
        expect(countOpenSeams(surfaces, after, affected)).toBe(0);
        expect(stripMesh(after, G.Lower).shells).toHaveLength(1);
        for (const part of chain.filter((p) => p !== thigh))
          expect(cuts.find((c) => c.section === part)).toEqual(
            previous.find((c) => c.section === part),
          );
      }
      const legs = corners.flatMap(([s]) => sectionSubtree(s, C.QUAD));
      for (const loss of [legs, [S.RIGHT_TORSO, ...legs]]) {
        const after = segmentBodySurfaces(surfaces, loss, cuts).surfaces;
        expect(joints(after).map((r) => r.size)).toEqual([0, 0, 0, 0]);
        expect(stripMesh(after, G.Lower).shells).toHaveLength(1);
        expect(
          countOpenSeams(
            surfaces,
            after,
            cuts.filter((c) => loss.includes(c.section)),
          ),
        ).toBe(0);
      }
      const receiver = print[level].cutPlan!.damageCuts!;
      expect(receiver).toHaveLength(1);
      expect(cuts.filter((c) => c.section === S.RIGHT_TORSO)).toEqual([
        ...previous.filter((c) => c.section === S.RIGHT_TORSO),
        ...receiver,
      ]);
      const side = [S.RIGHT_TORSO];
      const oldSide = segmentBodySurfaces(surfaces, side, [
        ...previous,
        ...receiver,
      ]);
      expect(
        surfaceDigest(segmentBodySurfaces(surfaces, side, cuts).surfaces),
      ).toBe(surfaceDigest(oldSide.surfaces));
    }
  },
  240_000,
);

itWithModels(
  'rejects incomplete paired Scorpion hip measurements without changing another design',
  async () => {
    const {
      print: { studio, board },
    } = await scorpion();
    const pair = {
      high: studio.strip,
      low: board.strip,
      studio: studio.cutPlan!,
      board: {
        ...board.cutPlan!,
        refined: board.cutPlan!.refined.filter(
          (c) => c.section !== S.REAR_RIGHT_THIGH,
        ),
      },
    };
    expect(withScorpionReceiver('other', pair)).toBe(pair);
    expect(withScorpionReceiver(id, pair) === undefined).toBe(true);
  },
  120_000,
);
