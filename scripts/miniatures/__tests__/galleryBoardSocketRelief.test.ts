/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { surfaceDigest } from '@/components/gameplay/miniatureAssets/surfaces';
import { IDENTITY_FRAME } from '@/components/gameplay/miniatureHierarchy/frames';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import type { IRemoval, IStripResult } from '../gallery/types';

import { relieveBoardSockets } from '../gallery/boardSocketRelief';
import { lipHeight } from '../gallery/launcherClearance';
import { prepareBody } from '../gallery/prepare';
import {
  exactGalleryPrint,
  galleryPrintFixture,
} from './galleryPrint.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

for (const [reference, model, total] of [
  ['titan-ti-1a', 'titan-ti-1aj', 4],
  ['titan-ii-ti-2p', 'titan-ii-ti-2pa', 1],
] as const) {
  itWithModels(
    'preserves the printed sockets while clearing the board recess on ' + model,
    async () => {
      const { board, studio } = await galleryPrintFixture(
        reference,
        C.BIPED,
        model,
      )();
      const sockets = board.paired.filter(
        (r) => r.kind === 'shell' && r.face?.wells,
      );
      expect(sockets).toHaveLength(total);
      for (const root of sockets) {
        const face = root.face!;
        const high = studio.paired.find((r) => r.face === face)!;
        expect(high.launcherLift).toBe(root.launcherLift);
        expect(face.maxSleeveDepth).toBeUndefined();
        expect(high.location).toBe(root.location);
        // These four- and six-tube artist banks have 0.51–0.52 model units of
        // visible depth. A test of their mouth planes alone misses the defect.
        for (const w of face.wells!) {
          const outline = Array.from({ length: 16 }, (_, i) => {
            const angle = (2 * Math.PI * i) / 16;
            return [
              w.x + w.radius * Math.cos(angle),
              w.z + w.radius * Math.sin(angle),
            ] as const;
          });
          const through = lipHeight(
            { ...face, outline, wells: [w] },
            board.strip.surfaces,
            -0.5,
          );
          expect(through?.peak).toBeLessThan(-0.499);
        }
      }
    },
    90000,
  );
}

itWithModels(
  'keeps the registered center and side torso plugs on the original mounting patch',
  async () => {
    const { job, recipes, directory } = exactGalleryPrint(
      'titan-ti-1a',
      'titan-ti-1aj',
    );
    const { record } = await prepareBody(job, recipes, directory, false);
    const board = record.levels.board;
    expect(board.registrationIssues).toEqual([]);
    expect(board.sectionIssues).toEqual([]);
    expect(record.checks.registration).toBe(true);
    // Independent measurements of the original, pre-relief mounting patches.
    for (const [id, origin] of [
      ['ct-front', [-0.2552412, 8.0995526, 40.8870846]],
      ['rt-front', [6.3144703, 3.0882578, 41.7224093]],
    ] as const) {
      const seat = board.table.hardpoints.find((s) => s.id === id)!;
      expect(seat.podFace?.profile?.wells).toHaveLength(4);
      origin.forEach((v, i) =>
        expect(seat.anchor.rest.origin[i]).toBeCloseTo(v, 5),
      );
    }
  },
  90000,
);

const face = {
  frame: IDENTITY_FRAME,
  width: 4,
  height: 4,
  outline: [
    [-2, -1.6],
    [-1.6, -2],
    [1.6, -2],
    [2, -1.6],
    [2, 1.6],
    [1.6, 2],
    [-1.6, 2],
    [-2, 1.6],
  ] as const,
  wells: [-0.85, 0.85].flatMap((x) =>
    [-0.85, 0.85].map((z) => ({ x, z, radius: 0.5 })),
  ),
};
const root: IRemoval = {
  face,
  location: L.LEFT_TORSO,
  rear: false,
  kind: 'shell',
  width: 4,
  height: 4,
  openings: 4,
  reach: 1,
  center: [0, -1, 0],
  capTriangles: 0,
  removedTriangles: 20,
  launcherLift: 0.01,
};
const pair = { studio: root, board: root };
const weapons = [
  {
    style: 'missile.srm.s1.r4',
    instanceId: 'rack',
    location: L.LEFT_TORSO,
    isRearMounted: false,
  },
] as const;
function panel(y: number, material = M.Armor): IStripResult {
  const surface = {
    material,
    group: G.Upper,
    positions: Float32Array.of(-3, y, -3, 3, y, -3, 3, y, 3, -3, y, 3),
    indices: Uint32Array.of(0, 2, 1, 0, 3, 2),
    normals: Float32Array.of(0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0),
  };
  return {
    surfaces: [surface],
    removals: [root],
    warnings: ['pre-existing source seam'],
  };
}

it('relieves only the obstructing board patch, keeping the shared perimeter and diagnostics', () => {
  const board = panel(-0.1),
    studio = panel(-0.9);
  const saved = surfaceDigest(board.surfaces);
  const result = relieveBoardSockets([pair], studio, board, weapons);
  expect(result).not.toBe(board);
  expect(result.removals).toBe(board.removals);
  expect(result.warnings).toEqual(board.warnings);
  expect(surfaceDigest(board.surfaces)).toBe(saved);
  expect(lipHeight(face, result.surfaces, -0.4)?.blocked).toBe(false);
  const mesh = result.surfaces[0];
  for (let j = 0; j < mesh.positions.length; j += 3) {
    const [x, y, z] = mesh.positions.subarray(j, j + 3);
    if (Math.max(Math.abs(x), Math.abs(z)) >= 2) expect(y).toBeCloseTo(-0.1, 6);
    expect(y).toBeLessThanOrEqual(-0.1 + 1e-5);
    expect(y).toBeGreaterThan(-0.9);
    expect(Math.hypot(...mesh.normals.subarray(j, j + 3))).toBeCloseTo(1, 5);
  }
  expect(relieveBoardSockets([pair], studio, result, weapons)).toBe(result);
});

it('declines protected, unmatched, nonconvex or already clear sockets and a shared obstruction', () => {
  const clear = panel(-0.9),
    low = panel(-0.1);
  for (const plate of [
    panel(-0.1, M.Helmet),
    panel(-0.1, M.Eye),
    panel(0.1),
    clear,
  ]) {
    expect(relieveBoardSockets([pair], clear, plate, weapons)).toBe(plate);
  }
  const unmatched = { ...root, face: { ...face } };
  expect(
    relieveBoardSockets([{ ...pair, board: unmatched }], clear, low, weapons),
  ).toBe(low);
  expect(relieveBoardSockets([pair], clear, low, [])).toBe(low);
  expect(
    relieveBoardSockets([pair], { ...clear, surfaces: [] }, low, weapons),
  ).toBe(low);
  expect(relieveBoardSockets([pair], low, low, weapons)).toBe(low);
  const concave = {
    ...root,
    face: {
      ...face,
      outline: face.outline.map((p, i) => (i === 2 ? ([1, -1.5] as const) : p)),
    },
  };
  expect(
    relieveBoardSockets(
      [{ studio: concave, board: concave }],
      clear,
      low,
      weapons,
    ),
  ).toBe(low);
});

it('repairs a matching T-junction and refuses to displace an open edge', () => {
  const board = panel(-0.1),
    studio = panel(-0.9),
    s = board.surfaces[0];
  const junction = {
    ...board,
    surfaces: [
      {
        ...s,
        positions: Float32Array.of(...s.positions, 0, -0.1, 0),
        normals: Float32Array.of(...s.normals, 0, 1, 0),
        indices: Uint32Array.of(0, 2, 1, 0, 3, 4, 4, 3, 2),
      },
    ],
  };
  const result = relieveBoardSockets([pair], studio, junction, weapons);
  expect(result).not.toBe(junction);
  expect(lipHeight(face, result.surfaces, -0.4)?.blocked).toBe(false);
  const gap = {
    ...board,
    surfaces: [{ ...s, indices: Uint32Array.of(0, 2, 1) }],
  };
  expect(relieveBoardSockets([pair], studio, gap, weapons)).toBe(gap);
});
