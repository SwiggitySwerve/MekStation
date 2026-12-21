/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import {
  applyFrame,
  invertFrame,
  IDENTITY_FRAME,
} from '@/components/gameplay/miniatureHierarchy/frames';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import type { IRemoval } from '../gallery/types';

import { clearLauncherLip } from '../gallery/launcherClearance';
import { galleryPrintFixture } from './galleryPrint.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

// Heights independently clipped from the original body triangles in each
// artist lip frame. Board trim crosses Lu Wei Bing's tilted plate between
// vertices, while Shogun has asymmetric shoulders and three raised tubes.
for (const [id, model, configuration, heights] of [
  [
    'arion-unknown',
    'arion-walker-configuration',
    C.QUADVEE,
    [
      [L.LEFT_TORSO, 0.11101604],
      [L.RIGHT_TORSO, 0.11101604],
    ],
  ],
  [
    'lu-wei-bing-ln-4b',
    'lu-wei-bing-standard',
    C.BIPED,
    [[L.LEFT_TORSO, 0.09115198]],
  ],
  [
    'shogun-shg-2h',
    'shogun-shg-2f',
    C.BIPED,
    [
      [L.LEFT_ARM, 0.1957092],
      [L.RIGHT_ARM, 0.19233567],
      [L.LEFT_TORSO, null],
      [L.RIGHT_TORSO, null],
    ],
  ],
  ['anzu-zu-g60', 'anzu-zu-g60', C.BIPED, [[L.LEFT_TORSO, 0.0000017]]],
] as const) {
  itWithModels(
    `clears the retained lip on both ${model} meshes without changing aim, profile or contact`,
    async () => {
      const print = await galleryPrintFixture(id, configuration, model)();
      for (const [location, high] of heights) {
        const original = print.studio.strip.removals.find(
          (r) => r.location === location && r.face,
        )!;
        const measured = original.face!;
        const local = invertFrame(measured.frame);
        // A diamond drum can receive an additional measured sleeve
        // allowance after the lip itself has cleared the retaining flange.
        const low = print.board.strip.removals.find(
          (r) => r.location === location && r.face,
        )!;
        // Lip height is measured before the board socket is recessed.
        // Replaying against its new liner would lose the original lift.
        const lip = clearLauncherLip(
          { studio: original, board: { ...low, face: measured } },
          print.studio.strip.surfaces,
          print.board.socketSource ?? print.board.strip.surfaces,
        );
        for (const level of [print.studio, print.board]) {
          const raw = level.strip.removals.find(
            (r) => r.location === location && r.face,
          )!;
          const final = level.paired.find(
            (r) => r.location === location && r.face,
          )!;
          const paired = level === print.studio ? lip.studio : lip.board;
          if (!final.face!.maxSleeveDepth)
            expect(final.face).toEqual(paired.face);
          else {
            expect(final.launcherLift).toBeGreaterThan(paired.launcherLift!);
            expect(final.face!.wells).toEqual(measured.wells);
          }
          expect(paired.center).toEqual(raw.center);
          expect(paired.reach).toEqual(raw.reach);
          const fitted = paired.face!;
          if (high === null) {
            expect(fitted).toBe(measured);
            expect(paired.launcherLift).toBeUndefined();
            continue;
          }
          const [x, y, z] = applyFrame(local, fitted.frame.origin);
          expect(y).toBeGreaterThan(high + 1e-5);
          expect(y).toBeLessThan(high + 0.0001);
          expect(y).toBeCloseTo(paired.launcherLift!, 8);
          expect(Math.hypot(x, z)).toBeLessThan(1e-8);
          expect(fitted).toEqual({
            ...measured,
            frame: { ...measured.frame, origin: fitted.frame.origin },
          });
        }
      }
    },
    90000,
  );
}

it('limits lift to backed, corroborated banks and ignores a shallow flange outside the mouths', () => {
  const face = {
    frame: IDENTITY_FRAME,
    width: 4,
    height: 2,
    outline: [
      [-2, -1],
      [2, -1],
      [2, 1],
      [-2, 1],
    ] as const,
    wells: [-1, 1].map((x) => ({ x, z: 0, radius: 0.5 })),
  };
  const root: IRemoval = {
    face,
    location: L.LEFT_TORSO,
    rear: false,
    center: [0, -0.5, 0],
    width: 4,
    height: 2,
    openings: 2,
    reach: 0.5,
    kind: 'shell',
    capTriangles: 0,
    removedTriangles: 40,
  };
  const pair = { studio: root, board: root };
  // All three vertices lie outside the measured bank. Only a strip at
  // the edge of the two bores projects through it.
  const flange = (depth: number, z = 0.45, material = M.Trim) => [
    {
      group: G.Upper,
      material,
      positions: Float32Array.of(-4, depth, z, 4, depth, z, 0, depth, 2),
      indices: Uint32Array.of(0, 1, 2),
      normals: new Float32Array(9),
    },
  ];
  const hit = flange(0.1);
  const result = clearLauncherLip(pair, hit, flange(0.12));
  expect(result.studio.launcherLift).toBeCloseTo(0.12, 3);
  expect(result.board.face).toBe(result.studio.face);
  expect(result.studio.face!.frame.origin[1]).toBeGreaterThan(0.12);
  expect(clearLauncherLip(pair, flange(-0.05), flange(0.1, 0.6))).toBe(pair);
  expect(clearLauncherLip(pair, hit, flange(0.35))).toBe(pair);
  expect(clearLauncherLip(pair, hit, flange(0.12, 0.45, M.Eye))).toBe(pair);
  const uncertain = { studio: root, board: { ...root, face: { ...face } } };
  expect(clearLauncherLip(uncertain, hit, hit)).toBe(uncertain);
  const malformed = {
    ...root,
    face: {
      ...face,
      wells: face.wells.map((w) => ({ ...w, radius: 1.5 })),
    },
  };
  const overlapping = { studio: malformed, board: malformed };
  expect(clearLauncherLip(overlapping, hit, hit)).toBe(overlapping);
});
