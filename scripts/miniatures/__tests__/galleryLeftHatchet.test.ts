/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { surfaceDigest } from '@/components/gameplay/miniatureAssets/surfaces';
import {
  LEVELS,
  transformByFrame,
} from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import { IDENTITY_FRAME } from '@/components/gameplay/miniatureHierarchy/frames';
import {
  SectionId as S,
  sectionSubtree,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import type { IHeldTool, IHeldToolInput } from '../gallery/heldTool';

import { heldToolPlan, pairedHeldTool } from '../gallery/heldTool';
import { stripGalleryWeapons } from '../gallery/strip';
import { stripMesh, StripEdits } from '../gallery/stripMesh';
import { continuousToolClearance } from '../gallery/toolClearance';
import { attached } from '../gallery/verifyFragments';
import { countOpenSeams } from '../gallery/verifySeams';
import { crosses, meshTree } from '../mounts/checks';
import { readHeldPrint } from './galleryHeldTool.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

const reference = 'buccaneer-bcn-3r';

function expectDamage(
  held: IHeldTool,
  input: IHeldToolInput,
  sizes: readonly number[],
) {
  const strip = stripGalleryWeapons(
    held.body,
    input.geometry,
    input.roster.loadout,
  );
  const plan = heldToolPlan(held, strip, input.geometry);
  expect(plan).toBeDefined();
  const body = strip.surfaces,
    cuts = plan!.refined;
  const chain = [
    S.LEFT_HAND,
    S.LEFT_FOREARM,
    S.LEFT_UPPER_ARM,
    S.LEFT_TORSO,
    S.RIGHT_TORSO,
  ];
  const tool = meshTree(held.tool);
  for (const [i, section] of chain.entries()) {
    const lost = sectionSubtree(section, input.geometry.configuration);
    const damage = segmentBodySurfaces(body, lost, cuts);
    expect(attached(tool, G.Upper, damage.surfaces)).toBe(
      section === S.RIGHT_TORSO,
    );
    if (i < sizes.length) {
      expect(damage.removedTriangles).toBe(sizes[i]);
      expect(damage.capTriangles).toBe(0);
    }
    expect(
      countOpenSeams(
        body,
        damage.surfaces,
        cuts.filter((c) => lost.includes(c.section)),
      ),
    ).toBe(0);
  }
  const lost = segmentBodySurfaces(body, [S.LEFT_HAND], cuts);
  expect(
    heldToolPlan(held, { ...strip, surfaces: lost.surfaces }, input.geometry),
  ).toBeUndefined();
}

itWithModels(
  'recovers the complete left BCN-3R hatchet and its pommel, retaining every finger until hand loss',
  async () => {
    const input = await readHeldPrint(reference, reference);
    const pair = pairedHeldTool(input);
    expect(pair).toBeDefined();
    for (const level of LEVELS) {
      const held = pair![level];
      const raw = input[level],
        original = stripMesh(raw, G.Upper);
      expect(held).toMatchObject({
        owner: S.LEFT_HAND,
        location: L.LEFT_ARM,
        equipmentId: 'hatchet',
        instanceId: 'mount:recovered:hatchet:Left Arm@4,5,6,7',
        shell: 15,
        fastener: 31,
        modelId: reference,
        sourceHash: input.asset.sourceHash,
        inputHash: input.asset[level].sha256,
        level,
      });
      const parts = new StripEdits(original);
      expect(
        parts.remove([
          ...original.shells[15].triangles,
          ...original.shells[31].triangles,
        ]),
      ).toBe(true);
      expect(surfaceDigest(held.tool)).toBe(surfaceDigest(parts.removed(raw)));
      expect(surfaceDigest(held.body)).toBe(surfaceDigest(parts.apply(raw)));
      expect(held.tool.reduce((a, s) => a + s.indices.length / 3, 0)).toBe(
        level === 'studio' ? 3635 : 617,
      );
      expect(held.grip.origin[0]).toBeCloseTo(-15, 1);
      expect(held.grip.forward[1]).toBeGreaterThan(0.95);
      expect(continuousToolClearance(held.body, held.tool)).toBeGreaterThan(14);
      expectDamage(
        held,
        input,
        level === 'studio' ? [4012, 5762, 9616] : [598, 1481, 2647],
      );
    }
  },
  90000,
);

itWithModels(
  'refuses a displaced pommel even when the GLB triangle count and hatchet grip still agree',
  async () => {
    const input = await readHeldPrint(reference, reference);
    const held = pairedHeldTool(input)!.board;
    expect(held.fastener).toBe(31);
    const [x, y, z] = held.grip.up;
    const raw = input.board,
      mesh = stripMesh(raw, G.Upper),
      edits = new StripEdits(mesh);
    expect(edits.remove(mesh.shells[31].triangles)).toBe(true);
    const cap = transformByFrame(edits.removed(raw), {
      ...IDENTITY_FRAME,
      origin: [-0.2 * x, -0.2 * y, -0.2 * z],
    });
    expect(
      pairedHeldTool({ ...input, board: [...edits.apply(raw), ...cap] })?.board
        .fastener,
    ).toBeUndefined();
  },
  60000,
);

itWithModels('leaves the empty 6W fist alone', async () => {
  const empty = await readHeldPrint(reference, 'buccaneer-bcn-6w');
  expect(pairedHeldTool(empty)).toBeUndefined();
});

itWithModels(
  'turns the low 5W hatchet clear of the knee between twist stops without losing the palm',
  async () => {
    const input = await readHeldPrint(reference, 'buccaneer-bcn-5w');
    const pair = pairedHeldTool(input);
    expect(pair).toBeDefined();
    for (const level of LEVELS) {
      const held = pair![level];
      const raw = input[level],
        mesh = stripMesh(raw, G.Upper),
        edits = new StripEdits(mesh);
      expect(
        edits.remove([
          ...mesh.shells[28].triangles,
          ...mesh.shells[27].triangles,
        ]),
      ).toBe(true);
      expect(held.shell).toBe(28);
      expect(held.fastener).toBe(27);
      expect(held.owner).toBe(S.LEFT_HAND);
      expect(held.location).toBe(L.LEFT_ARM);
      expect(held.modelId).toBe(input.asset.id);
      expect(held.inputHash).toBe(input.asset[level].sha256);
      expect(surfaceDigest(held.originalTool!)).toBe(
        surfaceDigest(edits.removed(raw)),
      );
      expect(surfaceDigest(held.body)).toBe(surfaceDigest(edits.apply(raw)));
      expect(held.sourceToFit!.scale).toBe(1);
      expect(surfaceDigest(held.tool)).toBe(
        surfaceDigest(transformByFrame(held.originalTool!, held.sourceToFit!)),
      );
      expect(
        continuousToolClearance(held.body, held.originalTool!),
      ).toBeLessThan(0);
      expect(continuousToolClearance(held.body, held.tool)).toBeGreaterThan(0);
      const yaw = (-110 * Math.PI) / 180;
      const legs = meshTree(raw.filter((s) => s.group === G.Lower));
      const intersects = (tool: IHeldTool['tool']) =>
        crosses(
          legs,
          meshTree(
            transformByFrame(tool, {
              ...IDENTITY_FRAME,
              forward: [-Math.sin(yaw), Math.cos(yaw), 0],
            }),
          ),
        );
      expect(intersects(held.originalTool!)).toBe(true);
      expect(intersects(held.tool)).toBe(false);
      expectDamage(
        held,
        input,
        level === 'studio' ? [3708, 5173, 8097] : [764, 1429, 2271],
      );
    }
  },
  90000,
);
