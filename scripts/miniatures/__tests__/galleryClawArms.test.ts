/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { assembleCustomMount } from '@/components/gameplay/miniatureAssets/assembleCustomMount';
import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import {
  HardpointFacing,
  SectionCutMode,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import {
  omittedSectionsForLocations,
  SectionId as S,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import { fitClawArms } from '../gallery/clawArms';
import { galleryCutPlan } from '../gallery/cuts';
import { selectsExactly } from '../gallery/cutsShell';
import { readGalleryJobs } from '../gallery/inputs';
import { prepareBody } from '../gallery/prepare';
import { seatContact } from '../gallery/seats';
import { frontFace } from '../gallery/stripCandidates';
import { stripMesh } from '../gallery/stripMesh';
import { printWithToolRetained } from './galleryHeldTool.test-support';
import { galleryPrintFixture } from './galleryPrint.test-support';
import { expectListedGaps } from './listedGaps.test-support';

/** The mech's tonnage sets every gun's size. */
const TONNAGE = 30;

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

const id = 'mantis-sa-mn';
const print = galleryPrintFixture(id);
let candidate: ReturnType<typeof prepareBody> | undefined;
async function measured() {
  const {
    jobs: [job],
    recipes,
    directory,
  } = readGalleryJobs([id]);
  return (candidate ??= prepareBody(job, recipes, directory, false));
}

const arms = [
  [L.LEFT_ARM, L.LEFT_TORSO, S.LEFT_UPPER_ARM, S.LEFT_FOREARM, 4, [11], [10]],
  [
    L.RIGHT_ARM,
    L.RIGHT_TORSO,
    S.RIGHT_UPPER_ARM,
    S.RIGHT_FOREARM,
    6,
    [12],
    [11],
  ],
] as const;

itWithModels(
  'seats Mantis custom guns on shoulder armor above the two detachable stock claws',
  async () => {
    const { record } = await measured();
    expect(record.approved).toBe(false);
    expect(record.modelId).toBe(id);
    expect(record.review).toEqual([]);
    expect(record.checks).toMatchObject({
      removals: true,
      paired: 5,
      requested: 5,
      sections: true,
      custom: true,
      registration: true,
    });
    await expectListedGaps(record);
    const selected = await print();
    for (const level of ['studio', 'board'] as const) {
      const {
        table,
        stockPlacements,
        probeIssues,
        sectionIssues,
        customIssues,
        registrationIssues,
      } = record.levels[level];
      expect(
        [probeIssues, sectionIssues, customIssues, registrationIssues].flat(),
      ).toEqual([]);
      expect(stockPlacements).toHaveLength(3);
      const mesh = stripMesh(selected[level].strip.surfaces, G.Upper);
      for (const [arm, torso, upper, , shoulder] of arms) {
        const rear = table.hardpoints.find(
          (s) => s.location === torso && s.facing === HardpointFacing.REAR,
        )!;
        const [rx, ry, rz] = seatContact(rear);
        const back = frontFace(mesh, undefined, rx, rz, -1);
        expect(back.shell).toBe(1);
        expect(back.depth).toBeCloseTo(-ry, 3);
        const [seat] = table.hardpoints.filter((s) => s.location === arm);
        expect(seat.section).toBe(upper);
        expect(seat.barrelFit).toBeUndefined();
        const [x, y, z] = seatContact(seat);
        const hit = frontFace(mesh, undefined, x, z, 1);
        expect(hit.shell).toBe(shoulder);
        expect(mesh.materialByTriangle[hit.triangle!]).toBe(M.Armor);
        expect(hit.depth).toBeCloseTo(y, 3);
      }
    }
  },
  90000,
);

itWithModels(
  'requires a paired claw roster, no hand and an intact contact chain on both arms',
  async () => {
    const selected = await print();
    const { geometry, stock, stockId } = selected;
    const { studio } = printWithToolRetained(selected);
    const loadout = stock.find((s) => s.id === stockId)!.roster.loadout;
    const surfaces = studio.strip.surfaces;
    const input = {
      geometry,
      surfaces,
      paired: studio.paired,
      stock: loadout,
      cuts: galleryCutPlan(surfaces, geometry).refined,
    };
    const picked = fitClawArms(input);
    expect(picked).toBeDefined();
    expect(
      fitClawArms({
        ...input,
        stock: loadout.filter((m) => m.location !== L.LEFT_ARM),
      }),
    ).toBeUndefined();
    expect(
      fitClawArms({
        ...input,
        geometry: {
          ...geometry,
          sections: [...geometry.sections, S.RIGHT_HAND],
        },
      }),
    ).toBeUndefined();
    const missing = segmentBodySurfaces(
      surfaces,
      [S.LEFT_FOREARM],
      picked!.cuts,
    );
    expect(
      fitClawArms({ ...input, surfaces: missing.surfaces }),
    ).toBeUndefined();
  },
  60000,
);

itWithModels(
  'removes only the retained wrist at forearm loss and drops its gun with the upper arm or torso',
  async () => {
    const { record } = await measured();
    const selected = await print();
    for (const level of ['studio', 'board'] as const) {
      const { table, customLoadout } = record.levels[level];
      const bodySurfaces = selected[level].strip.surfaces;
      const mesh = stripMesh(bodySurfaces, G.Upper);
      const custom = (omittedSections: readonly S[]) =>
        assembleCustomMount({
          tonnage: TONNAGE,
          assetId: id,
          bodySurfaces,
          level,
          loadout: customLoadout,
          table,
          omittedSections,
        }).placements;
      const intact = custom([]);
      expect(intact).toHaveLength(4);
      for (const [arm, torso, upper, forearm, shoulder, high, low] of arms) {
        const wrist = level === 'studio' ? high : low;
        const branch: number[] = [...wrist, shoulder, shoulder + 1];
        if (level === 'studio' && arm === L.RIGHT_ARM) branch.push(10);
        for (const [section, group] of [
          [forearm, wrist],
          [upper, branch],
        ] as const) {
          const cut = table.sectionCuts!.find((c) => c.section === section)!;
          expect(cut.mode).toBe(SectionCutMode.REMOVE_SHELLS);
          const expected = group.map((n) => mesh.shells[n]);
          expect(selectsExactly(bodySurfaces, mesh, cut, expected)).toBe(true);
          const omitted =
            section === forearm
              ? [forearm]
              : omittedSectionsForLocations([arm], table.configuration);
          expect(
            segmentBodySurfaces(bodySurfaces, omitted, table.sectionCuts),
          ).toMatchObject({
            capTriangles: 0,
            removedTriangles: expected.reduce(
              (sum, s) => sum + s.triangles.length,
              0,
            ),
          });
        }
        expect(custom([forearm])).toEqual(intact);
        expect(intact.filter((p) => p.section === upper)).toHaveLength(1);
        for (const location of [arm, torso]) {
          const omitted = omittedSectionsForLocations(
            [location],
            table.configuration,
          );
          expect(custom(omitted)).toEqual(
            intact.filter((p) => !omitted.includes(p.section)),
          );
        }
      }
    }
  },
  90000,
);
