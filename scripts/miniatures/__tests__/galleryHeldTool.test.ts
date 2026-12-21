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
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import { heldToolPlan, pairedHeldTool } from '../gallery/heldTool';
import { repairArm } from '../gallery/repairArm';
import { repairFragments } from '../gallery/repairFragments';
import { stripGalleryWeapons } from '../gallery/strip';
import { stripMesh, StripEdits } from '../gallery/stripMesh';
import { ShellContacts } from '../gallery/stripSupports';
import { continuousToolClearance } from '../gallery/toolClearance';
import { clearsLegs, hatchetGrip, pairedGrip } from '../gallery/toolGrip';
import { attached } from '../gallery/verifyFragments';
import { countOpenSeams } from '../gallery/verifySeams';
import { crosses, meshTree } from '../mounts/checks';
import { readHeldPrint } from './galleryHeldTool.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

const reference = 'neanderthal-ntl-ug';
const pick = 'hitotsume-kozo-hkz-1f';
const load = (id: string) => readHeldPrint(reference, id);

itWithModels(
  'measures the lowered Buccaneer shaft in depth through all sixteen palm and finger contacts',
  async () => {
    const source = await readHeldPrint('buccaneer-bcn-3r', 'buccaneer-bcn-5w');
    for (const level of LEVELS) {
      const mesh = stripMesh(source[level], G.Upper);
      const neighbors = new ShellContacts(mesh).neighbors(28);
      expect(neighbors).toHaveLength(16);
      expect(hatchetGrip(mesh, 28, neighbors)).toBeUndefined();
      const grip = hatchetGrip(mesh, 28, neighbors, 'y');
      expect(grip?.up[1]).toBeCloseTo(0.83, 2);
      expect(grip?.up[2]).toBeCloseTo(0.55, 2);
      expect(grip?.forward[2]).toBeLessThan(-0.8);
      expect(grip?.origin[0]).toBeCloseTo(-14.3, 1);
    }
  },
);

const chain = [
  S.RIGHT_HAND,
  S.RIGHT_FOREARM,
  S.RIGHT_UPPER_ARM,
  S.RIGHT_SHOULDER,
  S.RIGHT_TORSO,
];
for (const expected of [
  {
    id: reference,
    grip: [20.32, -0.78, 18.26],
    board: [45, 1264, 768, 284, 550],
    studio: [46, 8718, 2488, 904, 1218],
  },
  {
    id: 'neanderthal-ntl-ag',
    grip: [15.18, 14.91, 23.77],
    board: [18, 842, 814, 278, 494],
    studio: [18, 7006, 2446, 878, 1132],
  },
  {
    id: pick,
    grip: [13.39, 5.05, 18.425],
    board: [70, 352, 306, 398, 148],
    studio: [71, 2646, 1834, 2072, 746],
  },
]) {
  itWithModels(
    'matches the original ' +
      expected.id +
      ' hatchet and the full hand, cuff, arm and shoulder after ranged removal',
    async () => {
      const doubleEnded = expected.id === pick;
      const source = doubleEnded
        ? await readHeldPrint(pick, pick)
        : await load(expected.id);
      const pair = pairedHeldTool(source);
      expect(pair).toBeDefined();
      for (const level of LEVELS) {
        const result = pair![level],
          [shell, ...sizes] = expected[level];
        const raw = source[level];
        expect(result.owner).toBe(S.RIGHT_HAND);
        expect(result.modelId).toBe(source.asset.id);
        expect(result.sourceHash).toBe(source.asset.sourceHash);
        expect(result.inputHash).toBe(source.asset[level].sha256);
        expect(result.level).toBe(level);
        expect(result.shell).toBe(shell);
        expect(result.location).toBe(L.RIGHT_ARM);
        expect(result.equipmentId).toBe('hatchet');
        expect(result.instanceId).toBe(
          doubleEnded
            ? 'mount:recovered:hatchet:Right Arm@4,5,6,7'
            : 'mount:recovered:hatchet:Right Arm@4,5,6,7,8,9',
        );
        expect(frameErrors(result.grip)).toEqual([]);
        expect(result.grip.up[2]).toBeGreaterThan(0.8);
        expect(result.grip.forward[1]).toBeGreaterThan(
          doubleEnded ? 0.8 : 0.85,
        );
        for (const [i, v] of expected.grip.entries())
          expect(Math.abs(v - result.grip.origin[i])).toBeLessThan(0.1);
        const original = stripMesh(raw, G.Upper);
        const edit = new StripEdits(original);
        expect(edit.remove(original.shells[shell].triangles)).toBe(true);
        const native = edit.removed(raw);
        expect(surfaceDigest(result.originalTool ?? result.tool)).toBe(
          surfaceDigest(native),
        );
        expect(clearsLegs(result.body, native)).toBe(true);
        if (expected.id === reference) {
          const yaw = (-154 * Math.PI) / 180;
          const leg = meshTree(result.body.filter((s) => s.group === G.Lower));
          const contact = (piece: typeof result.tool) =>
            crosses(
              leg,
              meshTree(
                transformByFrame(piece, {
                  ...IDENTITY_FRAME,
                  forward: [-Math.sin(yaw), Math.cos(yaw), 0],
                }),
              ),
            );
          expect(contact(native)).toBe(true);
          expect(contact(result.tool)).toBe(false);
          expect(result.adjustment).toBeCloseTo((-12 * Math.PI) / 180, 2);
          expect(result.sourceToFit?.scale).toBe(1);
          expect(
            surfaceDigest(transformByFrame(native, result.sourceToFit!)),
          ).toBe(surfaceDigest(result.tool));
        } else expect(result.sourceToFit).toBeUndefined();
        expect(surfaceDigest(result.body)).toBe(surfaceDigest(edit.apply(raw)));
        const strip = stripGalleryWeapons(
          result.body,
          source.geometry,
          source.roster.loadout,
        );
        const plan = heldToolPlan(result, strip, source.geometry);
        expect(plan).toBeDefined();
        const cuts = plan!.refined,
          body = strip.surfaces;
        // On the Kozo the converter left fingertips from the opposite
        // hand below the waist. Check the actual repaired motion groups.
        const hand = doubleEnded
          ? (repairFragments(body, cuts, C.BIPED) ??
            repairArm(body, cuts, C.BIPED))
          : undefined;
        if (doubleEnded) expect(hand?.repairs[0].section).toBe(S.LEFT_HAND);
        const carrier = hand?.surfaces ?? body;
        expect(clearsLegs(carrier, result.tool)).toBe(true);
        expect(continuousToolClearance(carrier, result.tool)).toBeGreaterThan(
          0,
        );
        const tool = meshTree(result.tool);
        expect(attached(tool, G.Upper, body)).toBe(true);
        for (const [i, section] of chain.entries()) {
          const lost = sectionSubtree(section, C.BIPED);
          const damage = segmentBodySurfaces(body, lost, cuts);
          if (section !== S.RIGHT_TORSO) {
            expect(damage.removedTriangles).toBe(
              sizes.slice(0, i + 1).reduce((sum, n) => sum + n, 0),
            );
            expect(damage.capTriangles).toBe(0);
          } else expect(damage.capTriangles).toBeGreaterThan(0);
          expect(
            countOpenSeams(
              body,
              damage.surfaces,
              cuts.filter((c) => lost.includes(c.section)),
            ),
          ).toBe(0);
          expect(attached(tool, G.Upper, damage.surfaces)).toBe(false);
        }
      }
    },
    90000,
  );
}

itWithModels(
  'rejects missing, doubled or misplaced hatchets, an inconsistent coarse source and a damaged grip',
  async () => {
    const input = await load(reference);
    const { roster, geometry } = input;
    const mount = roster.loadout.find((m) => m.equipmentId === 'hatchet')!;
    const rest = roster.loadout.filter((m) => m !== mount);
    for (const loadout of [
      rest,
      [...rest, mount, mount],
      [...rest, { ...mount, location: L.LEFT_ARM }],
    ]) {
      expect(
        pairedHeldTool({ ...input, roster: { ...roster, loadout } })?.board
          .shell,
      ).toBeUndefined();
    }
    const pair = pairedHeldTool(input)!;
    expect(pairedGrip(pair.studio, pair.studio, 50)).toBeUndefined();
    expect(
      pairedGrip(
        pair.studio,
        {
          ...pair.board,
          equipmentId: 'hatchet',
          location: L.LEFT_ARM,
          owner: S.LEFT_HAND,
        },
        50,
      )?.board.owner,
    ).toBeUndefined();
    expect(
      pairedGrip(pair.studio, { ...pair.board, sourceHash: 'other-print' }, 50),
    ).toBeUndefined();
    expect(
      pairedGrip(
        pair.studio,
        { ...pair.board, instanceId: 'other-instance' },
        50,
      ),
    ).toBeUndefined();
    expect(
      pairedGrip(
        pair.studio,
        { ...pair.board, grip: { ...pair.board.grip, forward: [0, 0, 1] } },
        50,
      ),
    ).toBeUndefined();
    expect(
      pairedHeldTool({ ...input, board: input.studio })?.board.shell,
    ).toBeUndefined();
    const strip = stripGalleryWeapons(
      pair.board.body,
      geometry,
      roster.loadout,
    );
    const cuts = heldToolPlan(pair.board, strip, geometry)!.refined;
    const lost = segmentBodySurfaces(strip.surfaces, [S.RIGHT_HAND], cuts);
    expect(
      heldToolPlan(pair.board, { ...strip, surfaces: lost.surfaces }, geometry)
        ?.refined,
    ).toBeUndefined();
  },
  60000,
);
