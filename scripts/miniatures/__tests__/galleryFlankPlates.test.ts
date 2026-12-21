/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import {
  SectionId as S,
  sectionSubtree,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import { galleryCutPlan } from '../gallery/cuts';
import { registerFlankPlates } from '../gallery/cutsFlankPlates';
import { readGalleryJobs } from '../gallery/inputs';
import { prepareBody } from '../gallery/prepare';
import { frontFace } from '../gallery/stripCandidates';
import { stripMesh } from '../gallery/stripMesh';
import { shellWitness, witnessedShell } from '../gallery/stripShellGeometry';
import { countOpenSeams } from '../gallery/verifySeams';
import { createSectionGeometryCheck } from '../gallery/verifySections';
import { galleryPrintFixture } from './galleryPrint.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

function points(
  body: readonly IMiniatureSurface[],
  keep: (x: number, y: number, z: number) => boolean,
) {
  const points = new Set<string>();
  for (const { group, positions: p, indices } of body) {
    if (group !== G.Upper) continue;
    for (const v of indices) {
      const x = p[v * 3],
        y = p[v * 3 + 1],
        z = p[v * 3 + 2];
      if (keep(x, y, z)) points.add([x, y, z].join(','));
    }
  }
  return points;
}

const defiance = galleryPrintFixture('defiance-dfn-3c');
const gallant = galleryPrintFixture('gallant-glt-7-0');

for (const [ref, seat, x, wall] of [
  ['defiance-dfn-3c', 'lt-front', -8.8515625, -4.035],
  ['gallant-glt-7-0', 'ct-rear', 0.159375, -2.6],
] as const) {
  itWithModels(
    'keeps the measured socket when refining damage on ' + ref,
    async () => {
      const {
        jobs: [job],
        recipes,
        directory,
      } = readGalleryJobs([ref]);
      const { record } = await prepareBody(job, recipes, directory, false);
      for (const level of ['studio', 'board'] as const) {
        const fit = record.levels[level];
        const contact = fit.table.hardpoints.find((s) => s.id === seat)!;
        expect(contact.anchor.rest.origin[0]).toBeCloseTo(x, 5);
        expect(
          fit.table.sectionCuts!.find((c) => c.section === S.LEFT_TORSO)!.plane
            .point[0],
        ).toBeGreaterThan(wall);
        expect(fit.adjustedCuts).toContain(S.LEFT_TORSO);
        expect(fit.sectionIssues).toEqual([]);
        expect(fit.registrationIssues).toEqual([]);
        expect(fit.customIssues).toEqual([]);
        expect(fit.probeIssues).toEqual([]);
      }
    },
    120000,
  );
}

itWithModels(
  'releases both Defiance towers and their hinges without cutting the visor or central launcher pair',
  async () => {
    const pick = await defiance();
    expect(pick.asset.id).toBe('defiance-dfn-3c');
    for (const level of ['studio', 'board'] as const) {
      const {
        strip: { surfaces: body },
        paired,
        cutPlan,
      } = pick[level];
      const { refined } = cutPlan ?? galleryCutPlan(body, pick.geometry);
      const cuts = registerFlankPlates(body, refined, paired, C.BIPED);
      const check = createSectionGeometryCheck(body);
      const center = (x: number) => Math.abs(x) <= 4;
      const intact = points(body, center);
      expect(intact.size).toBeGreaterThan(0);
      for (const [id, arm, sign] of [
        [S.LEFT_TORSO, S.LEFT_UPPER_ARM, -1],
        [S.RIGHT_TORSO, S.RIGHT_UPPER_ARM, 1],
      ] as const) {
        const omitted = sectionSubtree(id, C.BIPED);
        const selected = cuts.filter((c) => omitted.includes(c.section));
        const after = segmentBodySurfaces(body, omitted, selected);
        const wall = cuts.find((c) => c.section === id)!;
        expect(check(wall)).toEqual([]);
        expect(countOpenSeams(body, after.surfaces, selected)).toBe(0);
        expect(points(after.surfaces, center)).toEqual(intact);
        // The inner hinge on the left is narrower than the roof. Include it
        // in the witness, and retain both towers when only an arm is hit.
        const tower = (x: number, _y: number, z: number) =>
          sign * x >= (sign < 0 ? 4.035 : 4.11) && sign * x < 10 && z > 40;
        const before = points(body, tower);
        expect(before.size).toBeGreaterThan(0);
        const armLoss = segmentBodySurfaces(
          body,
          sectionSubtree(arm, C.BIPED),
          cuts,
        );
        expect(points(armLoss.surfaces, tower)).toEqual(before);
        expect(points(after.surfaces, tower).size).toBe(0);
      }
      const conflict = paired.map((r) =>
        r.location === L.HEAD
          ? { ...r, center: [-4, r.center[1], r.center[2]] as const }
          : r,
      );
      const blocked = registerFlankPlates(body, refined, conflict, C.BIPED);
      expect(blocked.find((c) => c.section === S.LEFT_TORSO)).toEqual(
        refined.find((c) => c.section === S.LEFT_TORSO),
      );
    }
  },
  90000,
);

itWithModels(
  'separates the Gallant flank along the front groove and between the two rear plates',
  async () => {
    const pick = await gallant();
    expect(pick.asset.id).toBe('gallant-glt-10-0');
    for (const level of ['studio', 'board'] as const) {
      const {
        strip: { surfaces: body },
        paired,
        cutPlan,
      } = pick[level];
      const { refined } = cutPlan ?? galleryCutPlan(body, pick.geometry);
      const cuts = registerFlankPlates(body, refined, paired, C.BIPED);
      const original = stripMesh(body, G.Upper);
      const chest = (x: number, _y: number, z: number) => x >= -2.2 && z < 41;
      const intact = points(body, chest);
      expect(intact.size).toBeGreaterThan(0);
      const omitted = sectionSubtree(S.LEFT_TORSO, C.BIPED);
      const after = segmentBodySurfaces(body, omitted, cuts);
      const mesh = stripMesh(after.surfaces, G.Upper);
      const selected = cuts.filter((c) => omitted.includes(c.section));
      expect(countOpenSeams(body, after.surfaces, selected)).toBe(0);
      const check = createSectionGeometryCheck(body);
      for (const c of selected) expect(check(c)).toEqual([]);
      for (const i of [4, 5])
        expect(
          witnessedShell(mesh, shellWitness(original.shells[i])),
        ).toBeDefined();
      // A chopped rear plate loses its witness too. Check the entire volume
      // of its inboard half and the front of the same plate independently.
      expect(points(after.surfaces, chest)).toEqual(intact);
      for (const x of [-4, -3])
        for (const sign of [-1, 1]) {
          expect(
            frontFace(original, undefined, x, 36, sign).depth,
          ).toBeGreaterThan(0);
          expect(frontFace(mesh, undefined, x, 36, sign).depth).toBe(-Infinity);
        }
      expect(frontFace(mesh, undefined, -2, 36, 1).depth).toBeCloseTo(
        frontFace(original, undefined, -2, 36, 1).depth,
        4,
      );
      const conflict = [
        ...paired,
        {
          ...paired[0],
          location: L.CENTER_TORSO,
          center: [-3, 5, 36] as const,
        },
      ];
      const blocked = registerFlankPlates(body, refined, conflict, C.BIPED);
      expect(blocked.filter((c) => c.section === S.LEFT_TORSO)).toEqual(
        refined.filter((c) => c.section === S.LEFT_TORSO),
      );
    }
  },
  90000,
);
