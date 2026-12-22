/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { surfaceDigest } from '@/components/gameplay/miniatureAssets/surfaces';
import { MountLevel } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import { pointKey } from '@/components/gameplay/miniatureHierarchy/bodySegmentationClip';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import { measureLevel } from '../gallery/measure';
import { readGalleryRoster } from '../gallery/rosters';
import { withScorpionReceiver } from '../gallery/scorpionReceiver';
import { selectGalleryPrint } from '../gallery/selection';
import { stripMesh } from '../gallery/stripMesh';
import { countOpenSeams } from '../gallery/verifySeams';
import { exactGalleryPrint } from './galleryPrint.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

const id = 'scorpion-scp-1n';
async function loadPrint() {
  const { job, recipes, directory } = exactGalleryPrint(id, id);
  const roster = await readGalleryRoster(id, C.QUAD);
  const body = { ...job.body, variantIds: [id] };
  const print = selectGalleryPrint(
    { ...job, body },
    recipes,
    new Map([[id, roster]]),
    directory,
  );
  return { print, body };
}
let cached: ReturnType<typeof loadPrint> | undefined;
const scorpion = () => (cached ??= loadPrint());
type Body = readonly IMiniatureSurface[];
const visor = (body: Body) =>
  surfaceDigest(body.filter((s) => s.material === M.Eye));
function witnesses(body: Body) {
  const all = new Set<string>(),
    receiver = new Set<string>(),
    outside = new Set<string>();
  for (const { positions: p, indices } of body)
    for (const v of indices) {
      const x = p[3 * v],
        y = p[3 * v + 1],
        z = p[3 * v + 2];
      const key = pointKey(x, y, z);
      all.add(key);
      // The two faces left by the old cut are an L-shaped strip of the
      // same casting. Use the measured footprint on these artist meshes.
      if (x > 2.2 && x < 6.8 && y > -8 && y < 5.75 && z > 15.35 && z < 19) {
        if (z > 15.7) receiver.add(key);
      } else outside.add(key);
    }
  return { all, receiver, outside };
}

itWithModels(
  'drops both the Scorpion PPC inner wall and rear plate while retaining the central deck and all four legs',
  async () => {
    const { print, body } = await scorpion();
    const { asset, geometry, stockId, stock } = print;
    const loadouts = stock.map((s) => s.roster.loadout);
    let reference;
    for (const level of [MountLevel.Studio, MountLevel.Board]) {
      const {
        record,
        surfaces: raw,
        stockIssues,
      } = await measureLevel(
        { asset, geometry, stockId, loadouts, body, views: false },
        level,
        print[level],
        reference,
      );
      const { hardpoints, sectionCuts: cuts = [] } = record.table;
      reference = hardpoints;
      expect(stockIssues).toEqual([[]]);
      expect(record.customIssues).toEqual([]);
      expect(record.probeIssues).toEqual([]);
      expect(record.sectionIssues).toEqual([]);
      // A damage-only plane must not shift the sampled armor under
      // either of the nearby sockets on the intact artist hull.
      const seatX = (name: string) =>
        hardpoints.find((s) => s.id === name)!.anchor.rest.origin[0];
      expect(seatX('ct-front')).toBeCloseTo(-1.0535, 3);
      expect(seatX('rt-rear')).toBeCloseTo(-0.081, 3);
      const { receiver } = witnesses(raw);
      expect(receiver.size).toBeGreaterThan(150);
      const right = cuts.filter((c) => c.section === S.RIGHT_TORSO);
      const prior = right.slice(0, 2);
      const before = witnesses(
        segmentBodySurfaces(raw, [S.RIGHT_TORSO], prior).surfaces,
      );
      expect(before.receiver.size).toBeGreaterThan(100);
      const removed = segmentBodySurfaces(raw, [S.RIGHT_TORSO], cuts).surfaces;
      const after = witnesses(removed);
      expect(after.receiver.size).toBe(0);
      expect([...before.outside].filter((k) => !after.all.has(k))).toEqual([]);
      expect(visor(removed)).toBe(visor(raw));
      expect(stripMesh(removed, G.Lower).shells).toHaveLength(1);
      expect(countOpenSeams(raw, removed, right)).toBe(0);
      for (const other of [S.HEAD, S.LEFT_TORSO]) {
        const kept = segmentBodySurfaces(raw, [other], cuts).surfaces;
        expect(witnesses(kept).receiver).toEqual(receiver);
        const both = [other, S.RIGHT_TORSO];
        const combined = segmentBodySurfaces(raw, both, cuts).surfaces;
        expect(witnesses(combined).receiver.size).toBe(0);
        expect(
          countOpenSeams(
            raw,
            combined,
            cuts.filter((c) => both.includes(c.section)),
          ),
        ).toBe(0);
      }
    }
  },
  240_000,
);

itWithModels(
  'requires the same isolated Scorpion receiver on both meshes and leaves other designs alone',
  async () => {
    const {
      print: { studio, board },
    } = await scorpion();
    const initial = (s: typeof studio) => ({
      seed: s.cutPlan!.seed,
      refined: s.cutPlan!.refined,
    });
    const pair = {
      high: studio.strip,
      low: board.strip,
      studio: initial(studio),
      board: initial(board),
    };
    expect(withScorpionReceiver('other', pair)).toBe(pair);
    expect(withScorpionReceiver(undefined, pair)).toBe(pair);
    expect(withScorpionReceiver(id, undefined)).toBeUndefined();
    const low = {
      ...pair.low,
      removals: pair.low.removals.map((r) =>
        r.axis
          ? {
              ...r,
              center: [
                r.center[0] + r.width / 3,
                r.center[1],
                r.center[2],
              ] as const,
            }
          : r,
      ),
    };
    expect(withScorpionReceiver(id, { ...pair, low })).toBeUndefined();
    expect(studio.cutPlan!.damageCuts).toHaveLength(1);
    expect(board.cutPlan!.damageCuts).toHaveLength(1);
  },
  120_000,
);
