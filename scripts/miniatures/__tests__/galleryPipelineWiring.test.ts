/**
 * The Whitworth leg cuts, the Atlas R3 dish cut and the Assassin pod fit
 * have direct tests of their own. These cases run the whole preparation
 * of each body, so dropping a registration fails here.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type { ISectionCut } from '@/components/gameplay/miniatureHierarchy/hardpoints';

import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { surfaceDigest } from '@/components/gameplay/miniatureAssets/surfaces';
import { LEVELS } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import { pointKey } from '@/components/gameplay/miniatureHierarchy/bodySegmentationClip';
import { HardpointFacing } from '@/components/gameplay/miniatureHierarchy/hardpoints';
import {
  SectionId as S,
  sectionSubtree,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import { galleryCutPlan } from '../gallery/cuts';
import { prepareBody } from '../gallery/prepare';
import { stripMesh } from '../gallery/stripMesh';
import { countOpenSeams } from '../gallery/verifySeams';
import {
  exactGalleryPrint,
  galleryPrintFixture,
} from './galleryPrint.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

type Body = readonly IMiniatureSurface[];

/** The candidate record the gallery writes, and the artist body it was
 * measured on, with that body's unadjusted cut plan. */
function preparedFixture(referenceId: string, modelId: string) {
  const print = galleryPrintFixture(referenceId, C.BIPED, modelId);
  async function read() {
    const { job, recipes, directory } = exactGalleryPrint(referenceId, modelId);
    const { record } = await prepareBody(job, recipes, directory, false);
    expect(record.modelId).toBe(modelId);
    const selected = await print();
    return LEVELS.map((level) => {
      const body = selected[level].strip.surfaces;
      const { levels } = record;
      // The record's cuts apply to exactly this body.
      expect(levels[level].surfaceHash).toBe(surfaceDigest(body));
      const plan =
        selected[level].cutPlan ?? galleryCutPlan(body, selected.geometry);
      return {
        level,
        body,
        unadjusted: plan.refined,
        cuts: levels[level].table.sectionCuts!,
      };
    });
  }
  let cached: ReturnType<typeof read> | undefined;
  return () => (cached ??= read());
}

function points(body: Body, group: G, region: (p: number[]) => boolean) {
  const found = new Set<string>();
  for (const { group: g, positions: p, indices } of body) {
    if (g !== group) continue;
    for (const v of indices) {
      const q = [p[3 * v], p[3 * v + 1], p[3 * v + 2]];
      if (region(q)) found.add(pointKey(q[0], q[1], q[2]));
    }
  }
  return found;
}

const only = (cuts: readonly ISectionCut[], section: S) => {
  const found = cuts.filter((c) => c.section === section);
  expect(found).toHaveLength(1);
  return found[0];
};

const whitworth = preparedFixture('whitworth-wth-1s', 'whitworth-wth-1');

itWithModels(
  'drops each whole Whitworth thigh plate through the gallery preparation',
  async () => {
    for (const { body, unadjusted, cuts } of await whitworth()) {
      const left = only(unadjusted, S.LEFT_THIGH);
      const center = left.bounds!.hi[0];
      const flat = left.plane.point[2];
      const knee = only(unadjusted, S.LEFT_SHIN).plane.point[2];
      const roots = [S.LEFT_THIGH, S.RIGHT_THIGH];
      const limbs = roots.map((root) => sectionSubtree(root, C.BIPED));
      for (const omitted of [...limbs, limbs.flat()]) {
        const damaged = segmentBodySurfaces(body, omitted, cuts).surfaces;
        expect(
          countOpenSeams(
            body,
            damaged,
            cuts.filter((c) => omitted.includes(c.section)),
          ),
        ).toBe(0);
        for (const [i, root] of roots.entries()) {
          if (!omitted.includes(root)) continue;
          const out = (x: number) => (i ? 1 : -1) * (x - center);
          // The plate rises from the knee almost to the waist.
          const plate = ([x, , z]: number[]) => out(x) > 4 && z > knee;
          expect(points(body, G.Lower, plate).size).toBeGreaterThan(100);
          expect(points(damaged, G.Lower, plate).size).toBe(0);
          // The thighs lean inward. No inside face stays below the root.
          const sliver = ([x, , z]: number[]) => out(x) > 0 && z < flat;
          expect(points(damaged, G.Lower, sliver).size).toBe(0);
        }
      }
    }
  },
  600000,
);

/** Pieces of whole upper-body triangles beyond a side plane, apart from
 * the piece that runs on into the arm. Measured from the mesh alone. */
function detachedBeyond(body: Body, side: number, arm: number, floor: number) {
  const { positions: p, indices } = stripMesh(body, G.Upper);
  const parent = Array.from({ length: p.length / 3 }, (_, i) => i);
  const root = (v: number): number =>
    parent[v] === v ? v : (parent[v] = root(parent[v]));
  const beyond = (v: number) => p[3 * v] > side;
  const kept = new Set<number>();
  for (let t = 0; t < indices.length; t += 3) {
    const tri = [indices[t], indices[t + 1], indices[t + 2]];
    if (!tri.every(beyond)) continue;
    for (const v of tri) {
      kept.add(v);
      parent[root(v)] = root(tri[0]);
    }
  }
  const pieces = new Map<number, number[]>();
  for (const v of kept)
    pieces.set(root(v), [...(pieces.get(root(v)) ?? []), v]);
  return [...pieces.values()]
    .filter((piece) =>
      piece.every((v) => p[3 * v] < arm && p[3 * v + 2] > floor),
    )
    .flat()
    .map((v) => [p[3 * v], p[3 * v + 1], p[3 * v + 2]]);
}

const atlas = preparedFixture('atlas-as7-d', 'atlas-r3');

itWithModels(
  'keeps the whole Atlas R3 sensor dish after right-torso loss through the gallery preparation',
  async () => {
    const reach: Record<string, number> = {};
    for (const { level, body, unadjusted, cuts } of await atlas()) {
      const first = only(unadjusted, S.RIGHT_TORSO);
      // The dish stands above the head's base, beside the head, on its
      // own stalk: an upright right-torso plane through it isolates the
      // outer part of the dish from the shoulder.
      const dish = detachedBeyond(
        body,
        first.plane.point[0],
        only(unadjusted, S.RIGHT_UPPER_ARM).plane.point[0],
        only(unadjusted, S.HEAD).plane.point[2],
      );
      reach[level] = Math.max(-Infinity, ...dish.map((q) => q[0]));
      const lost = sectionSubtree(S.RIGHT_TORSO, C.BIPED);
      const damaged = segmentBodySurfaces(body, lost, cuts).surfaces;
      const after = points(damaged, G.Upper, () => true);
      expect(
        dish.filter((q) => !after.has(pointKey(q[0], q[1], q[2]))),
      ).toEqual([]);
      expect(
        countOpenSeams(
          body,
          damaged,
          cuts.filter((c) => lost.includes(c.section)),
        ),
      ).toBe(0);
      // Without a dish the dish step leaves the original cut alone. The
      // waist trim may add a separate lower-group cut for the same section.
      if (!dish.length)
        expect(
          cuts.filter(
            (c) => c.section === S.RIGHT_TORSO && c.group === first.group,
          ),
        ).toEqual([first]);
    }
    // Only the studio plane runs through the dish. Its rim reaches X 6.32.
    expect(reach.studio).toBeGreaterThan(6.2);
    expect(reach.board).toBe(-Infinity);
  },
  600000,
);

const assassin = galleryPrintFixture(
  'assassin-asn-21',
  C.BIPED,
  'assassin-asn-21',
);

itWithModels(
  'seats the Assassin launchers in the artist pods through the gallery preparation',
  async () => {
    await assassin();
    const { job, recipes, directory } = exactGalleryPrint(
      'assassin-asn-21',
      'assassin-asn-21',
    );
    const { record } = await prepareBody(job, recipes, directory, false);
    for (const level of LEVELS) {
      const front = record.levels[level].table.hardpoints.filter(
        (s) => s.facing === HardpointFacing.FRONT && s.podFace,
      );
      for (const [location, wells] of [
        [L.LEFT_TORSO, 2],
        [L.RIGHT_TORSO, 5],
      ] as const) {
        const pods = front.filter((s) => s.location === location);
        expect(pods).toHaveLength(1);
        expect(pods[0].podFace!.profile!.wells).toHaveLength(wells);
        // The torso is turned toward its left; the pod faces share that turn.
        const [x, y, z] = pods[0].anchor.rest.forward;
        expect(-0.31 * x + 0.95 * y - 0.1 * z).toBeGreaterThan(0.995);
      }
    }
  },
  600000,
);
