/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { assembleCustomMount } from '@/components/gameplay/miniatureAssets/assembleCustomMount';
import { surfaceDigest } from '@/components/gameplay/miniatureAssets/surfaces';
import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import {
  SectionId as S,
  sectionSubtree,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import { pairPrint } from '../gallery/pairedPrint';
import { prepareBody } from '../gallery/prepare';
import { verifyGalleryResult } from '../gallery/results';
import { readGalleryRoster } from '../gallery/rosters';
import { selectGalleryPrint } from '../gallery/selection';
import { galleryEyes } from '../gallery/stripMesh';
import { countOpenSeams } from '../gallery/verifySeams';
import { exactGalleryPrint } from './galleryPrint.test-support';

/** The mech's tonnage sets every gun's size. */
const TONNAGE = 65;

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

const id = 'thunderbolt-tdr-5s';
async function classic() {
  const { job, recipes, directory } = exactGalleryPrint(
    id,
    'thunderbolt-primitive',
  );
  const roster = await readGalleryRoster(id, C.BIPED);
  const selected = { ...job, body: { ...job.body, variantIds: [id] } };
  const print = selectGalleryPrint(
    selected,
    recipes,
    new Map([[id, roster]]),
    directory,
  );
  const result = await prepareBody(selected, recipes, directory, false);
  verifyGalleryResult(selected, result, false);
  return { print, roster, record: result.record };
}

let fixture: ReturnType<typeof classic> | undefined;
const load = () => (fixture ??= classic());
const hood = (x: number, y: number, z: number) =>
  x < -3 && x > -8.7 && y > 1 && y < 5.8 && z > 42.2;

itWithModels(
  'leaves both paint masks and wrist cuts intact when the two cockpit roofs disagree',
  async () => {
    const { print, roster } = await load();
    const { status } = print.stock[0];
    const board = print.board.original.map((s) => ({
      ...s,
      positions: s.positions.map((v, i) =>
        i % 3 === 0 && v < -3 && v > -9 && s.positions[i + 2] > 44
          ? v - 0.32
          : v,
      ),
    }));
    const pair = pairPrint({
      board,
      studio: print.studio.original,
      geometry: print.geometry,
      stockId: id,
      identified: false,
      roster,
      status,
      variants: [status.weapons],
    });
    for (const level of [pair.studio, pair.board]) {
      expect(level.paired).toHaveLength(8);
      expect(
        level.cutPlan?.refined.find((c) => c.section === S.LEFT_HAND)?.plane
          .normal,
      ).toEqual([0, 1, 0]);
      expect(galleryEyes(level.strip.surfaces, G.Upper).eye).toEqual(
        galleryEyes(level.original, G.Upper).eye,
      );
    }
  },
  90000,
);

// Sample the modeled canopy and the grille independently of the paint tags.
// The old glass mask covered the grille, so comparing the mask alone passed
// even as torso loss shaved the left-hand window off the actual head.
function corners(
  body: readonly IMiniatureSurface[],
  include: (x: number, y: number, z: number) => boolean,
) {
  const vertices = new Set<string>();
  for (const s of body) {
    if (s.group !== G.Upper) continue;
    for (const i of s.indices) {
      const p = s.positions.subarray(3 * i, 3 * i + 3);
      if (include(p[0], p[1], p[2])) vertices.add(p.join(','));
    }
  }
  return [...vertices].sort();
}

for (const level of ['board', 'studio'] as const) {
  itWithModels(
    'removes the complete right launcher casing without shearing the center sensor on ' +
      level,
    async () => {
      const { print, roster, record } = await load();
      const body = print[level].strip.surfaces;
      const { table, stockPlacements } = record.levels[level];
      const housing = (x: number, _y: number, z: number) =>
        x > 1.5 && x < 13.1 && z > 45;
      const sensor = (x: number, y: number, z: number) =>
        Math.abs(x) < 1 && y > 3.5 && z > 45.3;
      const spine = corners(body, sensor);
      expect(spine.length).toBeGreaterThan(2);
      expect(corners(body, housing).length).toBeGreaterThan(20);
      const rt = sectionSubtree(S.RIGHT_TORSO, C.BIPED);
      const cuts = table.sectionCuts!.filter((c) => rt.includes(c.section));
      const loss = segmentBodySurfaces(body, rt, cuts).surfaces;
      expect(corners(loss, housing)).toHaveLength(0);
      expect(corners(loss, sensor)).toEqual(spine);
      expect(corners(loss, hood)).toEqual(corners(body, hood));
      expect(countOpenSeams(body, loss, cuts)).toBe(0);
      const mounted = assembleCustomMount({
        tonnage: TONNAGE,
        assetId: print.asset.id,
        bodySurfaces: body,
        table,
        level,
        loadout: roster.loadout,
        omittedSections: rt,
      });
      const surviving = stockPlacements.filter((p) => !rt.includes(p.section));
      expect(surviving).toHaveLength(5);
      expect(mounted.placements).toEqual(surviving);
    },
    90000,
  );

  itWithModels(
    'preserves the offset Thunderbolt canopy when its left torso and five weapons leave on ' +
      level,
    async () => {
      const { print, roster, record } = await load();
      expect(record.approved).toBe(false);
      expect(record.review).toEqual(['strip-unlabeled:thunderbolt-primitive']);
      expect(record.checks).toMatchObject({
        paired: 8,
        requested: 8,
        sections: true,
        registration: true,
        custom: true,
      });
      const body = print[level].strip.surfaces;
      const { surfaceHash, table, stockPlacements } = record.levels[level];
      expect(surfaceDigest(body)).toBe(surfaceHash);
      const intact = corners(body, hood);
      expect(intact.length).toBeGreaterThan(50);
      const lt = sectionSubtree(S.LEFT_TORSO, C.BIPED);
      const cuts = table.sectionCuts!.filter((c) => lt.includes(c.section));
      expect(cuts.some((c) => c.section === S.LEFT_TORSO)).toBe(true);
      const removed = segmentBodySurfaces(body, lt, cuts);
      expect(corners(removed.surfaces, hood)).toEqual(intact);
      expect(countOpenSeams(body, removed.surfaces, cuts)).toBe(0);
      const mounted = assembleCustomMount({
        tonnage: TONNAGE,
        assetId: print.asset.id,
        bodySurfaces: body,
        table,
        level,
        loadout: roster.loadout,
        omittedSections: lt,
      });
      const surviving = stockPlacements.filter((p) => !lt.includes(p.section));
      expect(stockPlacements).toHaveLength(8);
      expect(surviving).toHaveLength(3);
      expect(mounted.placements).toEqual(surviving);
      expect(corners(mounted.surfaces, hood)).toEqual(intact);
    },
    90000,
  );

  itWithModels(
    'removes the sculpted Thunderbolt head and keeps the front grille on ' +
      level,
    async () => {
      const { print, record } = await load();
      const {
        original,
        strip: { surfaces: body },
      } = print[level];
      const grille = (x: number, y: number, z: number) =>
        x > -4.5 && x < 0.5 && y > 7 && z > 38.7 && z < 40;
      const originalGrille = corners(original, grille);
      expect(originalGrille.length).toBeGreaterThan(40);
      expect(corners(body, grille)).toEqual(originalGrille);
      expect(galleryEyes(original, G.Upper).eye.hi[2]).toBeLessThan(40);
      const glass = galleryEyes(body, G.Upper).eye;
      expect(glass.has).toBe(true);
      expect(glass.lo[2]).toBeGreaterThan(41.5);
      expect(glass.hi[0]).toBeLessThan(-2);
      const { table } = record.levels[level];
      const seat = table.hardpoints.find((s) => s.section === S.HEAD);
      expect(seat?.anchor.rest.origin[2]).toBeGreaterThan(42);
      const cuts = table.sectionCuts!.filter((c) => c.section === S.HEAD);
      const after = segmentBodySurfaces(body, [S.HEAD], cuts).surfaces;
      expect(corners(after, grille)).toEqual(originalGrille);
      const combined = [S.HEAD, ...sectionSubtree(S.LEFT_TORSO, C.BIPED)];
      const all = table.sectionCuts!.filter((c) =>
        combined.includes(c.section),
      );
      const both = segmentBodySurfaces(body, combined, all).surfaces;
      expect(countOpenSeams(body, both, all)).toBe(0);
      expect(corners(after, hood)).toHaveLength(0);
      expect(after.some((s) => s.material === M.Eye)).toBe(false);
      expect(countOpenSeams(body, after, cuts)).toBe(0);
    },
    90000,
  );
}
