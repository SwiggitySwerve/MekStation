/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import {
  SectionId as S,
  sectionSubtree,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';

import { galleryCutPlan } from '../gallery/cuts';
import { registerTorsoAttachments } from '../gallery/cutsAttachments';
import { readGalleryJobs } from '../gallery/inputs';
import { prepareBody } from '../gallery/prepare';
import { verifyGalleryResult } from '../gallery/results';
import { stripMesh } from '../gallery/stripMesh';
import { countOpenSeams } from '../gallery/verifySeams';
import { galleryPrintFixture } from './galleryPrint.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

itWithModels(
  'keeps the whole welded crossbar, dome and dish connected after Rifleman arm or flank loss',
  async () => {
    const print = await galleryPrintFixture('rifleman-rfl-1n')();
    expect(print.asset.id).toBe('rifleman-primitive-50-t');
    for (const level of ['studio', 'board'] as const) {
      const {
        strip: { surfaces },
        paired,
        cutPlan,
      } = print[level];
      const { refined } = cutPlan ?? galleryCutPlan(surfaces, print.geometry);
      const cuts = registerTorsoAttachments(
        surfaces,
        refined,
        paired,
        print.geometry.configuration,
      );
      const high = (parts: typeof surfaces) => {
        const mesh = stripMesh(parts, G.Upper);
        const shell = mesh.shells.find((s) =>
          s.triangles.some((f) => mesh.materialByTriangle[f] === M.Eye),
        )!;
        // A bounded clip can subdivide retained triangles along the plane.
        // Every artist vertex above the support shelf must stay on the visor shell.
        const points = new Set<string>();
        for (const f of shell.triangles) {
          for (let k = 0; k < 3; k++) {
            const j = mesh.indices[f * 3 + k] * 3;
            if (mesh.positions[j + 2] > 42)
              points.add(mesh.positions.slice(j, j + 3).join('/'));
          }
        }
        return points;
      };
      const roof = high(surfaces);
      expect(roof.size).toBeGreaterThan(300);
      for (const loss of [
        [S.LEFT_TORSO],
        [S.RIGHT_TORSO],
        [S.LEFT_UPPER_ARM],
        [S.RIGHT_UPPER_ARM],
        [S.LEFT_TORSO, S.RIGHT_TORSO],
      ]) {
        const omitted = loss.flatMap((s) =>
          sectionSubtree(s, print.geometry.configuration),
        );
        const active = cuts.filter((c) => omitted.includes(c.section));
        const after = segmentBodySurfaces(surfaces, omitted, cuts).surfaces;
        const retained = high(after);
        expect([...roof].filter((p) => !retained.has(p))).toHaveLength(0);
        expect(countOpenSeams(surfaces, after, active)).toBe(0);
      }
      expect(
        registerTorsoAttachments(
          surfaces,
          refined,
          [],
          print.geometry.configuration,
        ),
      ).toEqual(refined);
    }
  },
  90000,
);

itWithModels(
  'keeps the unmarked RK-4T forearm gun forward and on the cuff when the first position is blocked',
  async () => {
    const {
      jobs: [job],
      recipes,
      directory,
    } = readGalleryJobs(['rokurokubi-rk-4k']);
    const result = await prepareBody(job, recipes, directory, false);
    verifyGalleryResult(job, result, false);
    expect(result.record.modelId).toBe('rokurokubi-rk-4t');
    for (const level of ['studio', 'board'] as const) {
      const {
        table,
        customIssues,
        probeIssues,
        sectionIssues,
        registrationIssues,
      } = result.record.levels[level];
      const gun = table.hardpoints.find((s) => s.id === 'ra-front')!;
      expect(gun.section).toBe(S.RIGHT_FOREARM);
      expect(gun.anchor.rest.forward).toEqual([0, 1, 0]);
      expect([
        ...customIssues,
        ...probeIssues,
        ...sectionIssues,
        ...registrationIssues,
      ]).toEqual([]);
    }
  },
  180000,
);
