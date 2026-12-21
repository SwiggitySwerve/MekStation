/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { surfaceDigest } from '@/components/gameplay/miniatureAssets/surfaces';
import { LEVELS } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import { frameErrors } from '@/components/gameplay/miniatureHierarchy/frames';
import { SectionCutMode } from '@/components/gameplay/miniatureHierarchy/hardpoints';
import {
  sectionSubtree,
  SectionId as S,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';

import { heldToolPlan, pairedHeldTool } from '../gallery/heldTool';
import { readGalleryJobs } from '../gallery/inputs';
import { prepareBody } from '../gallery/prepare';
import { verifyGalleryResult } from '../gallery/results';
import { stripGalleryWeapons } from '../gallery/strip';
import { stripMesh, StripEdits } from '../gallery/stripMesh';
import { countOpenSeams } from '../gallery/verifySeams';
import { crosses, meshTree, sweptSeats } from '../mounts/checks';
import { readHeldPrint } from './galleryHeldTool.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

const reference = 'storm-raider-stm-r1';
const chain = [
  S.RIGHT_HAND,
  S.RIGHT_FOREARM,
  S.RIGHT_UPPER_ARM,
  S.RIGHT_SHOULDER,
  S.RIGHT_TORSO,
];

for (const pose of [
  {
    id: reference,
    up: [0.061, 0.938, 0.341],
    flange: [0.73, 0.19, -0.65],
    at: [10.83, -3.87, 18.61],
    studio: [31, 2378, 2524, 1936, 2436],
    board: [30, 520, 468, 698, 970],
  },
  {
    id: 'storm-raider-stm-r3',
    up: [0.22, -0.658, 0.72],
    flange: [0.74, 0.59, 0.31],
    at: [8.81, 9.33, 33.69],
    studio: [32, 2626, 2744, 1726, 1882],
    board: [31, 674, 552, 592, 624],
  },
]) {
  itWithModels(
    'takes only the ' +
      pose.id +
      ' mace and releases the entire grip on hand loss',
    async () => {
      const input = await readHeldPrint(reference, pose.id);
      const original = LEVELS.map((l) => surfaceDigest(input[l]));
      const pair = pairedHeldTool(input);
      expect(pair).toBeDefined();
      for (const level of LEVELS) {
        const held = pair![level],
          raw = input[level];
        const [shell, total, ...parts] = pose[level];
        expect(held).toMatchObject({
          owner: S.RIGHT_HAND,
          equipmentId: 'mace',
          shell,
          instanceId: 'mount:recovered:mace:Right Arm@4,5,6,7',
          modelId: pose.id,
          sourceHash: input.asset.sourceHash,
          inputHash: input.asset[level].sha256,
        });
        const mesh = stripMesh(raw, G.Upper),
          edit = new StripEdits(mesh);
        expect(edit.remove(mesh.shells[shell].triangles)).toBe(true);
        expect(surfaceDigest(held.body)).toBe(surfaceDigest(edit.apply(raw)));
        expect(surfaceDigest(held.tool)).toBe(surfaceDigest(edit.removed(raw)));
        expect(held.tool.reduce((n, s) => n + s.indices.length / 3, 0)).toBe(
          total,
        );
        expect(frameErrors(held.grip)).toEqual([]);
        expect(held.grip.scale).toBe(1);
        pose.at.forEach((value, i) =>
          expect(held.grip.origin[i]).toBeCloseTo(value, 1),
        );
        pose.up.forEach((value, i) =>
          expect(held.grip.up[i]).toBeCloseTo(value, 2),
        );
        pose.flange.forEach((value, i) =>
          expect(held.grip.forward[i]).toBeCloseTo(value, 1),
        );
        const base = held.body
          .filter((s) => s.group === G.Lower)
          .map((s) => ({ ...s, group: G.Upper }));
        expect(
          sweptSeats({ base }, [
            { seat: { id: 'mace', parent: G.Lower }, mesh: held.tool },
          ]),
        ).toEqual([]);
        const strip = stripGalleryWeapons(
          held.body,
          input.geometry,
          input.roster.loadout,
        );
        expect(strip.warnings).toEqual([]);
        const plan = heldToolPlan(held, strip, input.geometry);
        expect(plan).toBeDefined();
        const cuts = plan!.refined,
          tool = meshTree(held.tool);
        expect(crosses(tool, meshTree(strip.surfaces))).toBe(true);
        for (const [i, section] of chain.entries()) {
          const lost = sectionSubtree(section, input.geometry.configuration);
          const { surfaces, removedTriangles } = segmentBodySurfaces(
            strip.surfaces,
            lost,
            cuts,
          );
          if (i < parts.length) {
            expect(cuts.find((c) => c.section === section)?.mode).toBe(
              SectionCutMode.REMOVE_SHELLS,
            );
            expect(removedTriangles).toBe(
              parts.slice(0, i + 1).reduce((a, b) => a + b, 0),
            );
          }
          expect(
            countOpenSeams(
              strip.surfaces,
              surfaces,
              cuts.filter((c) => lost.includes(c.section)),
            ),
          ).toBe(0);
          expect(crosses(tool, meshTree(surfaces))).toBe(false);
          if (i === 0)
            expect(
              heldToolPlan(held, { ...strip, surfaces }, input.geometry),
            ).toBeUndefined();
        }
      }
      expect(LEVELS.map((l) => surfaceDigest(input[l]))).toEqual(original);
    },
    90000,
  );
}

itWithModels(
  'keeps the colliding STM-R2 mace and stale donor identities out of the tool library',
  async () => {
    const input = await readHeldPrint(reference, 'storm-raider-stm-r2');
    expect(pairedHeldTool(input)).toBeUndefined();
    const first = await readHeldPrint(reference, reference);
    expect(
      pairedHeldTool({
        ...first,
        asset: { ...first.asset, designId: input.asset.id },
      }),
    ).toBeUndefined();
    const raised = await readHeldPrint(reference, 'storm-raider-stm-r3');
    expect(
      pairedHeldTool({
        ...first,
        board: raised.board,
        asset: { ...first.asset, board: raised.asset.board },
      }),
    ).toBeUndefined();
  },
  60000,
);

itWithModels(
  'binds all four Storm Raider stock maces to the verified STM-R1 hand and leaves it empty on a ranged swap',
  async () => {
    const {
      jobs: [job],
      recipes,
      directory,
    } = readGalleryJobs([reference]);
    const result = await prepareBody(job, recipes, directory, false);
    verifyGalleryResult(job, result, false);
    const { record } = result;
    expect(record.modelId).toBe(reference);
    expect(record.checks).toMatchObject({
      geometry: true,
      paired: 2,
      requested: 2,
    });
    expect(record.variants).toHaveLength(4);
    const id = 'mount:recovered:mace:Right Arm@4,5,6,7';
    for (const variant of record.variants)
      expect(variant).toMatchObject({ clear: true, heldTool: id });
    for (const level of LEVELS) {
      const evidence = record.levels[level];
      const tool = evidence.heldTool!;
      expect(tool).toMatchObject({
        instanceId: id,
        equipmentId: 'mace',
        owner: S.RIGHT_HAND,
      });
      expect(tool.emptyHash).not.toBe(tool.stockHash);
      expect(tool.lostWith).toEqual(
        expect.arrayContaining([
          S.RIGHT_HAND,
          S.RIGHT_FOREARM,
          S.RIGHT_UPPER_ARM,
          S.RIGHT_TORSO,
        ]),
      );
      expect(tool.lostWith).not.toContain(S.LEFT_TORSO);
      expect(
        evidence.customLoadout.some((item) => item.equipmentId === 'mace'),
      ).toBe(false);
      expect(
        evidence.stockPlacements.some((item) => item.instanceId === id),
      ).toBe(false);
    }
  },
  120000,
);
