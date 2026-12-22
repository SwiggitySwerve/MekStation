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
  sectionSubtree,
  SectionId as S,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import { armToolPlan, pairedArmTools } from '../gallery/armTools';
import { stripGalleryWeapons } from '../gallery/strip';
import { stripMesh, StripEdits } from '../gallery/stripMesh';
import { continuousToolClearance } from '../gallery/toolClearance';
import { clearsLegs } from '../gallery/toolGrip';
import { attached } from '../gallery/verifyFragments';
import { countOpenSeams } from '../gallery/verifySeams';
import { meshTree } from '../mounts/checks';
import { readHeldPrint } from './galleryHeldTool.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

const mantis = 'mantis-sa-mn';
const nyx = 'nyx-nx-80';
const sides = [
  [L.LEFT_ARM, S.LEFT_FOREARM, S.LEFT_UPPER_ARM, S.LEFT_TORSO],
  [L.RIGHT_ARM, S.RIGHT_FOREARM, S.RIGHT_UPPER_ARM, S.RIGHT_TORSO],
] as const;

for (const expected of [
  {
    reference: mantis,
    id: mantis,
    kind: 'claw',
    studio: [
      [22, 23, 24, 25, 26, 27, 28],
      [8, 9, 10, 11, 18, 19, 20],
    ],
    board: [
      [20, 21, 22, 23, 24, 25, 26],
      [8, 9, 10, 11, 17, 18, 28],
    ],
  },
  {
    reference: mantis,
    id: 'mantis-mts-s',
    kind: 'claw',
    studio: [
      [7, 8, 9, 10, 11, 12, 13],
      [17, 27, 28, 29, 30, 31, 32],
    ],
    board: [
      [6, 7, 8, 9, 10, 11, 12],
      [16, 26, 27, 28, 29, 30, 31],
    ],
  },
  {
    reference: nyx,
    id: 'nyx-nx-90',
    kind: 'lance',
    studio: [[10], [9]],
    board: [[10], [9]],
  },
] as const) {
  itWithModels(
    expected.id === 'mantis-mts-s'
      ? 'measures both mantis-mts-s claws but withholds the pair when one crosses a knee between stops'
      : 'recovers both ' +
          expected.id +
          ' wrist tools and cuts only their own carriers',
    async () => {
      const input = await readHeldPrint(expected.reference, expected.id);
      const digests = LEVELS.map((level) => surfaceDigest(input[level]));
      const pair = pairedArmTools(input);
      expect(pair).toBeDefined();
      for (const level of LEVELS) {
        const result = pair![level];
        const source = input[level];
        const upper = stripMesh(source, G.Upper),
          lower = stripMesh(source, G.Lower);
        const all = new StripEdits(upper),
          caps = new StripEdits(lower);
        const strip = stripGalleryWeapons(
          result.body,
          input.geometry,
          input.roster.loadout,
        );
        for (const [i, [location, owner]] of sides.entries()) {
          const tool = result.tools[i];
          const ids = expected[level][i];
          expect(tool.body).toBe(result.body);
          expect(tool).toMatchObject({
            instanceId:
              'mount:recovered:' + expected.kind + ':' + location + '@3,4',
            equipmentId: expected.kind,
            location,
            owner,
            level,
            inputHash: input.asset[level].sha256,
            modelId: input.asset.id,
            sourceHash: input.asset.sourceHash,
          });
          expect(frameErrors(tool.grip)).toEqual([]);
          expect(tool.grip.scale).toBe(1);
          expect(tool.grip.origin[0] * (i ? 1 : -1)).toBeGreaterThan(11);
          expect(tool.shells!.slice().sort((a, b) => a - b)).toEqual(ids);
          expect(tool.shells).toContain(tool.shell);
          const raw = ids.flatMap((id) => upper.shells[id].triangles);
          const select = new StripEdits(upper);
          expect(select.remove(raw)).toBe(true);
          expect(all.remove(raw)).toBe(true);
          const original = [...select.removed(source)];
          if (expected.kind === 'lance') {
            const shaft = (level === 'studio' ? 17 : 19) - i;
            expect(tool.shaft).toBe(shaft);
            expect(tool.grip.forward[1]).toBeGreaterThan(0.95);
            const selectLower = new StripEdits(lower);
            expect(selectLower.remove(lower.shells[shaft].triangles)).toBe(
              true,
            );
            expect(caps.remove(lower.shells[shaft].triangles)).toBe(true);
            original.push(
              ...selectLower
                .removed(source)
                .map((s) => ({ ...s, group: G.Upper })),
            );
            expect(stripMesh(tool.tool, G.Upper).shells).toHaveLength(1);
          } else {
            expect(tool.shaft).toBeUndefined();
            expect(stripMesh(tool.tool, G.Upper).shells).toHaveLength(7);
          }
          expect(surfaceDigest(tool.tool)).toBe(surfaceDigest(original));
          expect(clearsLegs(strip.surfaces, tool.tool)).toBe(true);
        }
        expect(surfaceDigest(result.body)).toBe(
          surfaceDigest(caps.apply(all.apply(source))),
        );
        const [left, right] = result.tools;
        expect(
          continuousToolClearance(strip.surfaces, right.tool),
        ).toBeGreaterThan(0);
        const gap = continuousToolClearance(strip.surfaces, left.tool);
        if (expected.id === 'mantis-mts-s') {
          // A negative radial bound alone does not establish a collision.
          // Intersect the actual posed triangles between the 60 and 120 degree stops.
          const yaw = ((level === 'studio' ? 82 : 87) * Math.PI) / 180;
          const witness = transformByFrame(left.tool, {
            ...IDENTITY_FRAME,
            forward: [-Math.sin(yaw), Math.cos(yaw), 0],
          });
          expect(gap).toBeLessThan(0);
          expect(attached(meshTree(witness), G.Lower, strip.surfaces)).toBe(
            true,
          );
          expect(armToolPlan(result, strip, input.geometry)).toBeUndefined();
          expect(surfaceDigest(source)).toBe(digests[LEVELS.indexOf(level)]);
          continue;
        }
        expect(gap).toBeGreaterThan(0);
        const plan = armToolPlan(result, strip, input.geometry);
        expect(plan).toBeDefined();
        const tools = result.tools.map((t) => ({
          owner: t.owner,
          tree: meshTree(t.tool),
        }));
        for (const [, owner, arm, torso] of sides) {
          for (const root of [owner, arm, torso]) {
            const omitted = sectionSubtree(root);
            const used = plan!.refined.filter((c) =>
              omitted.includes(c.section),
            );
            const loss = segmentBodySurfaces(strip.surfaces, omitted, used);
            expect(loss.removedTriangles).toBeGreaterThan(0);
            expect(countOpenSeams(strip.surfaces, loss.surfaces, used)).toBe(0);
            for (const part of tools)
              expect(attached(part.tree, G.Upper, loss.surfaces)).toBe(
                !omitted.includes(part.owner),
              );
          }
        }
        expect(
          armToolPlan(
            { ...result, tools: [result.tools[1], result.tools[0]] },
            strip,
            input.geometry,
          ),
        ).toBeUndefined();
      }
    },
    60000,
  );
}

itWithModels(
  'withholds mismatched, unlabelled and hand-equipped arm tools',
  async () => {
    const input = await readHeldPrint(mantis, mantis);
    const { asset, roster, geometry } = input;
    const changed = (change: object) => ({
      ...roster,
      loadout: roster.loadout.map((m) =>
        m.location === L.LEFT_ARM ? { ...m, ...change } : m,
      ),
    });
    for (const bad of [
      { asset: { ...asset, designId: undefined } },
      { asset: { ...asset, designId: 'mantis-mts-t' } },
      {
        geometry: {
          ...geometry,
          sections: [...geometry.sections, S.LEFT_HAND],
        },
      },
      {
        geometry: {
          ...geometry,
          sections: geometry.sections.filter((s) => s !== S.RIGHT_FOREARM),
        },
      },
      { roster: changed({ equipmentId: 'lance' }) },
      { roster: changed({ isRearMounted: true }) },
      {
        roster: {
          ...roster,
          loadout: roster.loadout.filter((m) => m.location !== L.RIGHT_ARM),
        },
      },
      { board: input.studio },
    ])
      expect(pairedArmTools({ ...input, ...bad })).toBeUndefined();
    const other = await readHeldPrint(mantis, 'mantis-mts-s');
    expect(
      pairedArmTools({
        ...input,
        board: other.board,
        asset: { ...asset, board: other.asset.board },
      }),
    ).toBeUndefined();
    const nyx90 = await readHeldPrint(nyx, 'nyx-nx-90');
    const mesh = stripMesh(nyx90.board, G.Lower);
    const edits = new StripEdits(mesh);
    expect(edits.remove(mesh.shells[18].triangles)).toBe(true);
    const board = edits.apply(nyx90.board);
    const corrected = {
      ...nyx90.asset.board,
      triangles: nyx90.asset.board.triangles - mesh.shells[18].triangles.length,
    };
    expect(
      pairedArmTools({
        ...nyx90,
        board,
        asset: { ...nyx90.asset, board: corrected },
      }),
    ).toBeUndefined();
  },
  30000,
);
