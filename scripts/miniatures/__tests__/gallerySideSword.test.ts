/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { surfaceDigest } from '@/components/gameplay/miniatureAssets/surfaces';
import {
  LEVELS,
  transformByFrame,
} from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import {
  frameErrors,
  IDENTITY_FRAME,
} from '@/components/gameplay/miniatureHierarchy/frames';
import {
  SectionId as S,
  sectionSubtree,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import { heldToolPlan, pairedHeldTool } from '../gallery/heldTool';
import { readGalleryJobs } from '../gallery/inputs';
import { prepareBody } from '../gallery/prepare';
import { verifyGalleryResult } from '../gallery/results';
import { stripGalleryWeapons } from '../gallery/strip';
import { stripMesh, StripEdits } from '../gallery/stripMesh';
import { continuousToolClearance } from '../gallery/toolClearance';
import { clearsLegs } from '../gallery/toolGrip';
import { countOpenSeams } from '../gallery/verifySeams';
import { crosses, meshTree } from '../mounts/checks';
import { readHeldPrint } from './galleryHeldTool.test-support';
jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);
const ref = 'rokurokubi-rk-4k',
  print = 'rokurokubi-rk-4t';

itWithModels(
  'recovers the complete native RK-4T sword and keeps every split fingertip on the moving hand',
  async () => {
    const source = await readHeldPrint(ref, print);
    const pair = pairedHeldTool(source);
    expect(pair).toBeDefined();
    const chain = [
      S.RIGHT_HAND,
      S.RIGHT_FOREARM,
      S.RIGHT_UPPER_ARM,
      S.RIGHT_SHOULDER,
      S.RIGHT_TORSO,
    ];
    for (const level of LEVELS) {
      const held = pair![level],
        raw = source[level];
      const [blade, faces, ...totals] =
        level === 'board'
          ? [5, 272, 912, 1478, 2544, 2810]
          : [37, 976, 4428, 6624, 10580, 12194];
      const mesh = stripMesh(raw, G.Upper);
      const edit = new StripEdits(mesh);
      expect(mesh.shells[blade].triangles).toHaveLength(faces);
      expect(edit.remove(mesh.shells[blade].triangles)).toBe(true);
      const original = edit.removed(raw);
      const asPrinted = edit.apply(raw);
      const below = stripMesh(asPrinted, G.Lower);
      const tips = new StripEdits(below);
      const ids = level === 'board' ? [30, 31, 32, 33] : [30, 31, 32, 33, 34];
      const selected = ids.flatMap((id) => below.shells[id].triangles);
      expect(selected).toHaveLength(level === 'board' ? 68 : 316);
      expect(tips.remove(selected)).toBe(true);
      const fingers = tips.removed(asPrinted);
      const repaired = [
        ...tips.apply(asPrinted),
        ...fingers.map((s) => ({ ...s, group: G.Upper })),
      ];
      expect(surfaceDigest(held.body)).toBe(surfaceDigest(repaired));
      expect(surfaceDigest(held.tool)).toBe(surfaceDigest(original));
      expect(held.sourceToFit).toBeUndefined();
      expect(held.owner).toBe(S.RIGHT_HAND);
      expect(frameErrors(held.grip)).toEqual([]);
      expect(held.grip.up[0]).toBeGreaterThan(0.8);
      expect(held.grip.up[2]).toBeLessThan(-0.4);
      const angle = Math.PI / 18;
      const midturn = meshTree(
        transformByFrame(original, {
          ...IDENTITY_FRAME,
          forward: [-Math.sin(angle), Math.cos(angle), 0],
        }),
      );
      expect(clearsLegs(asPrinted, original)).toBe(true);
      expect(crosses(midturn, meshTree(fingers))).toBe(true);
      expect(
        crosses(
          midturn,
          meshTree(held.body.filter((s) => s.group === G.Lower)),
        ),
      ).toBe(false);
      expect(clearsLegs(held.body, held.tool)).toBe(true);
      expect(continuousToolClearance(held.body, held.tool)).toBeGreaterThan(0);
      const strip = stripGalleryWeapons(
        held.body,
        source.geometry,
        source.roster.loadout,
      );
      const plan = heldToolPlan(held, strip, source.geometry);
      expect(plan).toBeDefined();
      const unrepaired = stripGalleryWeapons(
        asPrinted,
        source.geometry,
        source.roster.loadout,
      );
      expect(heldToolPlan(held, unrepaired, source.geometry)).toBeUndefined();
      const cuts = plan!.refined;
      const sword = meshTree(held.tool);
      expect(crosses(sword, meshTree(strip.surfaces))).toBe(true);
      for (const [i, part] of chain.entries()) {
        const gone = sectionSubtree(part, C.BIPED);
        const damage = segmentBodySurfaces(strip.surfaces, gone, cuts);
        if (i < totals.length) expect(damage.removedTriangles).toBe(totals[i]);
        expect(crosses(sword, meshTree(damage.surfaces))).toBe(false);
        expect(
          countOpenSeams(
            strip.surfaces,
            damage.surfaces,
            cuts.filter((c) => gone.includes(c.section)),
          ),
        ).toBe(0);
      }
    }
    expect(pairedHeldTool({ ...source, board: source.studio })).toBeUndefined();
    expect(
      pairedHeldTool({ ...source, asset: { ...source.asset, designId: ref } }),
    ).toBeUndefined();
  },
  90000,
);

itWithModels(
  'keeps the sword out of the empty hand and custom swap and binds only matching stock swords',
  async () => {
    const {
      jobs: [job],
      directory,
      recipes,
    } = readGalleryJobs([ref]);
    const result = await prepareBody(job, recipes, directory, false);
    const { record } = result;
    expect(record.modelId).toBe(print);
    expect(record.approved).toBe(false);
    expect(record.checks).toMatchObject({
      paired: 2,
      requested: 2,
      registration: true,
      sections: true,
      custom: true,
    });
    for (const level of LEVELS) {
      const row = record.levels[level],
        tool = row.heldTool!;
      expect(tool).toMatchObject({
        owner: S.RIGHT_HAND,
        modelId: print,
        equipmentId: 'sword',
        level,
      });
      expect(tool.stockHash).not.toBe(tool.emptyHash);
      expect(tool.lostWith).toEqual(
        expect.arrayContaining([
          S.RIGHT_HAND,
          S.RIGHT_FOREARM,
          S.RIGHT_UPPER_ARM,
          S.RIGHT_TORSO,
        ]),
      );
      expect(tool.lostWith).not.toContain(S.LEFT_TORSO);
      expect(row.stockPlacements.map((p) => p.style)).toHaveLength(1);
      expect(row.customLoadout.some((m) => m.equipmentId === 'sword')).toBe(
        false,
      );
      expect(row.customIssues).toEqual([]);
      expect(row.sectionIssues).toEqual([]);
      expect(row.registrationIssues).toEqual([]);
      for (const id of [ref, print])
        expect(record.variants.find((v) => v.stockId === id)).toMatchObject({
          heldTool: tool.instanceId,
          clear: true,
        });
      expect(
        record.variants.find((v) => v.stockId === 'rokurokubi-rk-4x')?.heldTool,
      ).not.toBe(tool.instanceId);
    }
    verifyGalleryResult(job, result, false);
  },
  120000,
);
