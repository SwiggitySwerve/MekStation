/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import {
  merge,
  surfaceDigest,
} from '@/components/gameplay/miniatureAssets/surfaces';
import {
  LEVELS,
  transformByFrame,
} from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import {
  composeFrames,
  frameErrors,
  IDENTITY_FRAME,
  invertFrame,
} from '@/components/gameplay/miniatureHierarchy/frames';
import { SectionCutMode } from '@/components/gameplay/miniatureHierarchy/hardpoints';
import {
  sectionSubtree,
  SectionId as S,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import { heldToolPlan, pairedHeldTool } from '../gallery/heldTool';
import { stripGalleryWeapons } from '../gallery/strip';
import { stripMesh, StripEdits } from '../gallery/stripMesh';
import { continuousToolClearance } from '../gallery/toolClearance';
import { countOpenSeams } from '../gallery/verifySeams';
import { crosses, meshTree, sweptSeats, TWIST_STEPS } from '../mounts/checks';
import { readHeldPrint } from './galleryHeldTool.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

const reference = 'shiro-sh-1v';
const chain = [
  S.RIGHT_HAND,
  S.RIGHT_FOREARM,
  S.RIGHT_UPPER_ARM,
  S.RIGHT_SHOULDER,
  S.RIGHT_TORSO,
];
for (const sample of [
  {
    id: 'shiro-sh-2p',
    angle: 31,
    shaft: 18,
    rivet: 49,
    board: [48, 898, 764, 716, 344, 88],
    studio: [48, 4672, 3338, 2702, 1192, 632],
  },
  {
    id: reference,
    angle: 11,
    shaft: undefined,
    rivet: 94,
    board: [81, 699, 856, 528, 326, 80],
    studio: [82, 4259, 3520, 2290, 1166, 616],
  },
]) {
  itWithModels(
    'fits the complete ' +
      sample.id +
      ' sword in the hand and rejects the original collision at both levels',
    async () => {
      const source = await readHeldPrint(reference, sample.id);
      const rawHashes = LEVELS.map((l) => surfaceDigest(source[l]));
      const pair = pairedHeldTool(source);
      expect(pair).toBeDefined();
      expect(TWIST_STEPS).toHaveLength(6);
      for (const level of LEVELS) {
        const held = pair![level],
          raw = source[level],
          [shell, total, ...parts] = sample[level];
        expect(held.owner).toBe(S.RIGHT_HAND);
        expect(held.equipmentId).toBe('sword');
        expect(held.instanceId).toBe(
          'mount:recovered:sword:Right Arm@4,5,6,7,8',
        );
        expect(held.inputHash).toBe(source.asset[level].sha256);
        expect([held.shell, held.fastener, held.shaft]).toEqual([
          shell,
          sample.rivet,
          sample.shaft,
        ]);
        const upper = stripMesh(raw, G.Upper),
          lower = stripMesh(raw, G.Lower);
        const blade = upper.shells[shell].triangles,
          rivet = upper.shells[sample.rivet].triangles;
        expect(new StripEdits(upper).remove(blade)).toBe(false);
        const top = new StripEdits(upper),
          bottom = new StripEdits(lower);
        expect(top.remove([...blade, ...rivet])).toBe(true);
        if (sample.shaft !== undefined)
          expect(bottom.remove(lower.shells[sample.shaft].triangles)).toBe(
            true,
          );
        const body = bottom.apply(top.apply(raw));
        expect(surfaceDigest(held.body)).toBe(surfaceDigest(body));
        const original = merge([
          ...top.removed(raw),
          ...bottom.removed(raw).map((s) => ({ ...s, group: G.Upper })),
        ]);
        expect(surfaceDigest(held.originalTool!)).toBe(surfaceDigest(original));
        expect(held.tool.reduce((n, s) => n + s.indices.length / 3, 0)).toBe(
          total,
        );
        expect(held.tool.every((s) => s.group === G.Upper)).toBe(true);
        expect(stripMesh(held.tool, G.Upper).shells).toHaveLength(2);
        expect(frameErrors(held.grip)).toEqual([]);
        expect(frameErrors(held.sourceToFit!)).toEqual([]);
        expect(held.sourceToFit!.scale).toBe(1);
        expect(held.sourceToFit!.origin[2]).toBe(0);
        expect(held.adjustment).toBeCloseTo((sample.angle * Math.PI) / 180);
        expect(
          surfaceDigest(transformByFrame(original, held.sourceToFit!)),
        ).toBe(surfaceDigest(held.tool));
        const base = body
          .filter((s) => s.group === G.Lower)
          .map((s) => ({ ...s, group: G.Upper }));
        const sweep = (mesh: typeof held.tool) =>
          sweptSeats({ base }, [
            { seat: { id: 'right', parent: G.Lower }, mesh },
          ]).map((s) => s.twistSteps);
        expect(sweep(original)).toEqual(
          sample.shaft === undefined
            ? [0, 3, -1]
            : level === 'board'
              ? [1, 2, 3, -1]
              : [1, 2, 3, -2, -1],
        );
        expect(sweep(held.tool)).toEqual([]);
        // The previous SH-2P fit cleared all six stops but struck the knee
        // twenty degrees into the turn. Check the witness and the full arc.
        const turn = Math.PI / 9;
        const legs = meshTree(base);
        const clipsKnee = (mesh: typeof held.tool) =>
          crosses(
            legs,
            meshTree(
              transformByFrame(mesh, {
                ...IDENTITY_FRAME,
                forward: [-Math.sin(turn), Math.cos(turn), 0],
              }),
            ),
          );
        expect(clipsKnee(held.tool)).toBe(false);
        expect(continuousToolClearance(body, held.tool)).toBeGreaterThan(0);
        const strip = stripGalleryWeapons(
          body,
          source.geometry,
          source.roster.loadout,
        );
        const plan = heldToolPlan(held, strip, source.geometry);
        expect(plan).toBeDefined();
        if (sample.shaft !== undefined) {
          // Reproduce the previous 22° fit, rounding the translation to
          // one shared contact pose for the two GLBs.
          const angle = (22 * Math.PI) / 180;
          const stale = {
            ...IDENTITY_FRAME,
            origin: [2.19, -4, 0],
            forward: [-Math.sin(angle), Math.cos(angle), 0],
          } as const;
          const tool = transformByFrame(original, stale);
          expect(sweep(tool)).toEqual([]);
          expect(clipsKnee(tool)).toBe(true);
          const nativeGrip = composeFrames(
            invertFrame(held.sourceToFit!),
            held.grip,
          );
          expect(
            heldToolPlan(
              {
                ...held,
                tool,
                sourceToFit: stale,
                adjustment: angle,
                grip: composeFrames(stale, nativeGrip),
              },
              strip,
              source.geometry,
            )?.refined.length,
          ).toBeUndefined();
        }
        const cuts = plan!.refined,
          tool = meshTree(held.tool);
        expect(cuts.find((c) => c.section === S.HEAD)?.mode).toBe(
          SectionCutMode.REMOVE_SHELLS,
        );
        expect(crosses(tool, meshTree(strip.surfaces))).toBe(true);
        expect(
          heldToolPlan(
            {
              ...held,
              tool: original,
              grip: composeFrames(invertFrame(held.sourceToFit!), held.grip),
            },
            strip,
            source.geometry,
          )?.refined.length,
        ).toBeUndefined();
        for (const [i, section] of chain.entries()) {
          const lost = sectionSubtree(section, C.BIPED);
          const damage = segmentBodySurfaces(strip.surfaces, lost, cuts);
          if (i < parts.length)
            expect(damage.removedTriangles).toBe(
              parts.slice(0, i + 1).reduce((a, b) => a + b, 0),
            );
          expect(
            countOpenSeams(
              strip.surfaces,
              damage.surfaces,
              cuts.filter((c) => lost.includes(c.section)),
            ),
          ).toBe(0);
          expect(crosses(tool, meshTree(damage.surfaces))).toBe(false);
        }
      }
      expect(LEVELS.map((l) => surfaceDigest(source[l]))).toEqual(rawHashes);
    },
    90000,
  );
}
itWithModels(
  'withholds both sword candidates for a stale stock identity or an absent pole at one level',
  async () => {
    const source = await readHeldPrint(reference, 'shiro-sh-2p');
    expect(
      pairedHeldTool({
        ...source,
        asset: { ...source.asset, designId: reference },
      }),
    ).toBeUndefined();
    const lower = stripMesh(source.board, G.Lower),
      edit = new StripEdits(lower);
    expect(edit.remove(lower.shells[18].triangles)).toBe(true);
    const board = edit.apply(source.board);
    const asset = {
      ...source.asset,
      board: {
        ...source.asset.board,
        triangles: board.reduce((n, s) => n + s.indices.length / 3, 0),
      },
    };
    expect(pairedHeldTool({ ...source, asset, board })).toBeUndefined();
  },
  60000,
);
