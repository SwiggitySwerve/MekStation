/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { surfaceDigest } from '@/components/gameplay/miniatureAssets/surfaces';
import {
  LEVELS,
  MountLevel,
  transformByFrame,
} from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import {
  IDENTITY_FRAME,
  frameErrors,
} from '@/components/gameplay/miniatureHierarchy/frames';
import { SectionCutMode } from '@/components/gameplay/miniatureHierarchy/hardpoints';
import {
  SectionId as S,
  sectionSubtree,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import { components } from '../gallery/bayComponents';
import { pairedHeldTool, heldToolPlan } from '../gallery/heldTool';
import { recoverRetractableBlade } from '../gallery/retractableBlade';
import { rosterStatus } from '../gallery/rosters';
import { stripMesh, StripEdits } from '../gallery/stripMesh';
import { wellGraph } from '../gallery/stripWells';
import { continuousToolClearance } from '../gallery/toolClearance';
import { pairToolPrint } from '../gallery/toolPrint';
import { countOpenSeams } from '../gallery/verifySeams';
import { crosses, meshTree } from '../mounts/checks';
import { readHeldPrint } from './galleryHeldTool.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

// Per-level source shell, blade triangle count and measured rail depth.
// The last column gives studio up.x, forward.x and forward.z.
// Deva's studio blade shares one vertex with its casing.
const samples = [
  [
    'archangel-c-ang',
    'o-invictus',
    [21, 110, 3.126],
    [21, 108, 3.126],
    [0.172, -0.025, -0.395],
  ],
  [
    'deva-c-dva',
    'o-invictus',
    [19, 114, 6.418],
    [21, 112, 6.418],
    [0.169, -0.04, -0.394],
  ],
  [
    'grigori-c-grg',
    'o-invictus',
    [29, 112, 5.383],
    [29, 120, 5.383],
    [0.258, -0.015, -0.395],
  ],
  [
    'malak-c-mk',
    'o-invictus',
    [27, 114, 5.056],
    [27, 106, 5.058],
    [0.385, 0.011, -0.348],
  ],
  [
    'preta-c-prt',
    'o-invictus',
    [13, 96, 8.911],
    [13, 50, 8.777],
    [0.211, 0.115, 0.005],
  ],
  [
    'preta-c-prt',
    'ou-exanimus',
    [33, 86, 10.176],
    [33, 26, 10.207],
    [0, 0, -0.087],
  ],
  [
    'seraph-c-srp',
    'o-invictus',
    [27, 150, -3.081],
    [27, 150, -3.084],
    [0.258, -0.015, -0.546],
  ],
  [
    'seraph-c-srp',
    'oa-dominus',
    [17, 152, 9.305],
    [17, 142, 9.305],
    [0.216, -0.142, -0.129],
  ],
] as const;

const chain = [S.LEFT_HAND, S.LEFT_FOREARM, S.LEFT_UPPER_ARM, S.LEFT_SHOULDER];
for (const [base, variant, studio, board, [lean, side, slope]] of samples) {
  const id = base + '-' + variant;
  itWithModels(
    'retains the exact extended blade and independent wrist rail on ' + id,
    async () => {
      const input = await readHeldPrint(base + '-o-invictus', id);
      const status = rosterStatus(input.roster, false);
      const pair = pairToolPrint({
        ...input,
        identified: true,
        stockId: id,
        status,
        variants: [status.weapons],
      });
      expect(pair).toBeDefined();
      for (const level of LEVELS) {
        const [shell, n, depth] = level === 'studio' ? studio : board;
        const view = pair![level],
          held = view.heldTool!;
        expect(held).toMatchObject({
          level,
          shell,
          modelId: id,
          inputHash: input.asset[level].sha256,
          sourceHash: input.asset.sourceHash,
          equipmentId: 'retractable-blade',
          owner: S.LEFT_FOREARM,
          location: L.LEFT_ARM,
          instanceId: input.roster.loadout.find(
            (m) => m.equipmentId === 'retractable-blade',
          )!.instanceId,
        });
        expect(held.grip.origin[1]).toBeCloseTo(depth, 2);
        expect(held.grip.scale).toBe(1);
        expect(frameErrors(held.grip)).toEqual([]);
        expect(held.grip.forward[1]).toBeGreaterThan(0.8);
        expect(held.grip.up[2]).toBeGreaterThan(0.7);
        expect(Math.abs(held.grip.up[0] - lean)).toBeLessThan(0.03);
        expect(Math.abs(held.grip.forward[0] - side)).toBeLessThan(0.01);
        expect(Math.abs(held.grip.forward[2] - slope)).toBeLessThan(0.01);
        expect(held.sourceToFit).toBeUndefined();
        expect(held.adjustment).toBeUndefined();
        const raw = input[level],
          mesh = stripMesh(raw, G.Upper),
          original = mesh.shells[shell];
        const faces =
          original.triangles.length === n
            ? original.triangles
            : components(wellGraph(mesh)).find(
                (p) =>
                  mesh.shellByTriangle[p.triangles[0]] === shell &&
                  p.triangles.length === n,
              )!.triangles;
        const edits = new StripEdits(mesh);
        expect(edits.remove(faces)).toBe(true);
        expect(surfaceDigest(held.tool)).toBe(
          surfaceDigest(edits.removed(raw)),
        );
        expect(surfaceDigest(held.body)).toBe(surfaceDigest(edits.apply(raw)));
        const body = view.strip.surfaces,
          cuts = view.cutPlan!.refined,
          tree = meshTree(held.tool);
        expect(continuousToolClearance(body, held.tool)).toBeGreaterThan(2.8);
        expect(crosses(tree, meshTree(body))).toBe(true);
        let prior = 0;
        for (const section of [...chain, S.LEFT_TORSO, S.RIGHT_TORSO]) {
          const lost = sectionSubtree(section, input.geometry.configuration);
          const damaged = segmentBodySurfaces(body, lost, cuts);
          expect(crosses(tree, meshTree(damaged.surfaces))).toBe(
            section === S.LEFT_HAND || section === S.RIGHT_TORSO,
          );
          expect(
            countOpenSeams(
              body,
              damaged.surfaces,
              cuts.filter((c) => lost.includes(c.section)),
            ),
          ).toBe(0);
          if (chain.includes(section)) {
            expect(cuts.find((c) => c.section === section)?.mode).toBe(
              SectionCutMode.REMOVE_SHELLS,
            );
            expect(damaged.removedTriangles).toBeGreaterThan(prior);
            expect(damaged.capTriangles).toBe(0);
            prior = damaged.removedTriangles;
          }
        }
      }
    },
    100000,
  );
}

itWithModels(
  'withholds an unlabelled or cross-arm blade and refuses a loose pin or unsupported post-strip wrist',
  async () => {
    const id = 'grigori-c-grg-o-invictus',
      input = await readHeldPrint(id, id);
    const pair = pairedHeldTool(input);
    expect(pair).toBeDefined();
    expect(
      recoverRetractableBlade(
        input.asset,
        input.board,
        MountLevel.Studio,
        pair!.board.instanceId,
      ),
    ).toBeUndefined();
    expect(
      recoverRetractableBlade(input.asset, input.board, MountLevel.Board, ''),
    ).toBeUndefined();
    expect(
      pairedHeldTool({
        ...input,
        asset: { ...input.asset, designId: undefined },
      }),
    ).toBeUndefined();
    expect(
      pairedHeldTool({
        ...input,
        asset: { ...input.asset, designId: 'grigori-c-grg-oa-dominus' },
      }),
    ).toBeUndefined();
    const loadout = input.roster.loadout.map((m) =>
      m.equipmentId === 'retractable-blade'
        ? { ...m, location: L.RIGHT_ARM }
        : m,
    );
    expect(
      pairedHeldTool({ ...input, roster: { ...input.roster, loadout } }),
    ).toBeUndefined();
    for (const level of LEVELS) {
      const raw = input[level],
        mesh = stripMesh(raw, G.Upper);
      for (const i of [28, 29]) {
        const edit = new StripEdits(mesh);
        expect(edit.remove(mesh.shells[i].triangles)).toBe(true);
        const shifted = transformByFrame(edit.removed(raw), {
          ...IDENTITY_FRAME,
          origin: [-6, 0, 0],
        });
        expect(
          pairedHeldTool({
            ...input,
            [level]: [...edit.apply(raw), ...shifted],
          }),
        ).toBeUndefined();
      }
      const held = pair![level],
        empty = stripMesh(held.body, G.Upper),
        edits = new StripEdits(empty);
      expect(edits.remove(empty.shells[28].triangles)).toBe(true);
      expect(
        heldToolPlan(
          held,
          { surfaces: edits.apply(held.body), removals: [], warnings: [] },
          input.geometry,
        ),
      ).toBeUndefined();
    }
  },
  60000,
);
