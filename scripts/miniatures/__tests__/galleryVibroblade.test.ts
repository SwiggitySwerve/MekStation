/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { surfaceDigest } from '@/components/gameplay/miniatureAssets/surfaces';
import {
  LEVELS,
  transformByFrame,
} from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import {
  composeFrames,
  frameErrors,
  invertFrame,
} from '@/components/gameplay/miniatureHierarchy/frames';
import {
  SectionId as S,
  sectionSubtree,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import { heldToolPlan, pairedHeldTool } from '../gallery/heldTool';
import { moveShells } from '../gallery/moveShells';
import { sideSwordArm } from '../gallery/sideSword';
import { stripGalleryWeapons } from '../gallery/strip';
import { galleryBounds, stripMesh, StripEdits } from '../gallery/stripMesh';
import { continuousToolClearance } from '../gallery/toolClearance';
import { clearsLegs, inToolHand } from '../gallery/toolGrip';
import { pairedVibroblade } from '../gallery/vibroblade';
import { crosses, meshTree } from '../mounts/checks';
import { readHeldPrint } from './galleryHeldTool.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);
const ref = 'rokurokubi-rk-4k',
  source = 'rokurokubi-rk-4x',
  target = 'rokurokubi-rk-4t';

itWithModels(
  'fits all five native RK-4X vibroblade shells to the RK-4T hand at unchanged size',
  async () => {
    const donor = await readHeldPrint(ref, source);
    const carrier = await readHeldPrint(ref, target);
    const sword = pairedHeldTool(carrier)!;
    const blade = pairedVibroblade(donor, sword);
    expect(blade).toBeDefined();
    for (const level of LEVELS) {
      const fit = blade![level],
        host = sword[level],
        raw = donor[level];
      const ids =
        level === 'board' ? [63, 73, 74, 99, 100] : [64, 65, 74, 75, 100];
      const mesh = stripMesh(raw, G.Upper),
        edit = new StripEdits(mesh);
      const faces = ids.flatMap((id) => mesh.shells[id].triangles);
      expect(faces).toHaveLength(level === 'board' ? 342 : 1406);
      expect(edit.remove(faces)).toBe(true);
      const native = edit.removed(raw);
      expect(fit).toMatchObject({
        modelId: target,
        level,
        owner: S.RIGHT_HAND,
        sourceHash: carrier.asset.sourceHash,
        inputHash: carrier.asset[level].sha256,
        equipmentId: 'smallvibroblade',
        instanceId: 'mount:recovered:smallvibroblade:Right Arm@4',
      });
      expect(fit.donor).toMatchObject({
        modelId: source,
        stockId: source,
        inputHash: donor.asset[level].sha256,
        sourceHash: donor.asset.sourceHash,
        shells: ids,
      });
      expect(fit.body).toBe(host.body);
      expect(fit.grip).toEqual(host.grip);
      expect(fit.adjustment).toBeUndefined();
      const { grip } = fit.donor;
      expect(frameErrors(grip)).toEqual([]);
      expect(grip.up[0]).toBeGreaterThan(0.95);
      expect(grip.forward[1]).toBeLessThan(-0.85);
      const before = moveShells(
        edit.apply(raw),
        G.Lower,
        level === 'board' ? [31, 32, 33] : [8, 9, 10, 11],
        'waist-rim',
      )!;
      const bare = stripMesh(before.surfaces, G.Upper);
      const hand = bare.shells.filter((s) => s.lo[0] > 0 && s.lo[1] > 9.5);
      const palm = bare.shells[level === 'board' ? 53 : 54];
      expect(inToolHand(bare, { hand, palm }, native, grip)).toBe(true);
      expect(continuousToolClearance(before.surfaces, native)).toBeGreaterThan(
        0,
      );
      expect(surfaceDigest(fit.originalTool)).toBe(surfaceDigest(native));
      expect(stripMesh(fit.tool, G.Upper).shells).toHaveLength(5);
      const map = composeFrames(host.grip, invertFrame(grip));
      expect(fit.sourceToFit).toEqual(map);
      expect(map.scale).toBe(1);
      expect(surfaceDigest(fit.tool)).toBe(
        surfaceDigest(transformByFrame(native, map)),
      );
      const strip = stripGalleryWeapons(
        host.body,
        carrier.geometry,
        carrier.roster.loadout,
      );
      const plan = heldToolPlan(host, strip, carrier.geometry)!;
      const upper = stripMesh(strip.surfaces, G.Upper);
      const parts = sideSwordArm(upper, galleryBounds(strip.surfaces).height)!;
      expect(inToolHand(upper, parts, fit.tool, fit.grip)).toBe(true);
      expect(clearsLegs(strip.surfaces, fit.tool)).toBe(true);
      expect(continuousToolClearance(strip.surfaces, fit.tool)).toBeGreaterThan(
        0,
      );
      const tree = meshTree(fit.tool);
      for (const id of [
        S.RIGHT_HAND,
        S.RIGHT_FOREARM,
        S.RIGHT_UPPER_ARM,
        S.RIGHT_TORSO,
        S.LEFT_TORSO,
      ]) {
        const damage = segmentBodySurfaces(
          strip.surfaces,
          sectionSubtree(id, C.BIPED),
          plan.refined,
        );
        expect(crosses(tree, meshTree(damage.surfaces))).toBe(
          id === S.LEFT_TORSO,
        );
      }
    }
  },
  120000,
);

itWithModels(
  'declines a donor with a lost fastener, wrong stock identity, incompatible grip or mismatched slot',
  async () => {
    const donor = await readHeldPrint(ref, source);
    const carrier = pairedHeldTool(await readHeldPrint(ref, target))!;
    expect(pairedVibroblade(donor, carrier)).toBeDefined();
    const upper = stripMesh(donor.board, G.Upper),
      edits = new StripEdits(upper);
    expect(edits.remove(upper.shells[100].triangles)).toBe(true);
    const board = edits.apply(donor.board);
    const asset = {
      ...donor.asset,
      board: {
        ...donor.asset.board,
        triangles: board.reduce((n, s) => n + s.indices.length / 3, 0),
      },
    };
    expect(
      pairedVibroblade({ ...donor, asset, board }, carrier),
    ).toBeUndefined();
    expect(
      pairedVibroblade(
        { ...donor, asset: { ...donor.asset, designId: target } },
        carrier,
      ),
    ).toBeUndefined();
    expect(
      pairedVibroblade(donor, {
        ...carrier,
        board: {
          ...carrier.board,
          grip: { ...carrier.board.grip, origin: [0, 0, 0] },
        },
      }),
    ).toBeUndefined();
    const loadout = donor.roster.loadout.map((m) =>
      m.equipmentId === 'smallvibroblade'
        ? { ...m, instanceId: carrier.board.instanceId }
        : m,
    );
    expect(
      pairedVibroblade(
        { ...donor, roster: { ...donor.roster, loadout } },
        carrier,
      ),
    ).toBeUndefined();
  },
  90000,
);
