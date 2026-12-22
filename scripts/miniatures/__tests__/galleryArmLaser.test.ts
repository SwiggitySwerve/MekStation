/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type { IMiniatureMount } from '@/components/gameplay/miniatureWorkshop/loadout/types';

import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { surfaceDigest } from '@/components/gameplay/miniatureAssets/surfaces';
import { pointKey } from '@/components/gameplay/miniatureHierarchy/bodySegmentationClip';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import { fitBarrels, matchesBarrel } from '../gallery/barrels';
import { galleryCutPlan } from '../gallery/cuts';
import { readGalleryJobs } from '../gallery/inputs';
import { readGalleryRoster, type IGalleryRoster } from '../gallery/rosters';
import { fitGallerySeats } from '../gallery/seats';
import { selectGalleryPrint } from '../gallery/selection';
import { stripGalleryWeapons } from '../gallery/strip';
import { clearTrimBox, type ISlicePiece } from '../gallery/stripCandidates';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

it('keeps adjoining fingers outside a cut even where the two boundaries just touch', () => {
  const gun: ISlicePiece = {
    shell: 1,
    ring: { lo: [21, 16, 23], hi: [26, 16, 31] },
    lo: [21, 16, 22],
    hi: [26, 24, 31],
    crossings: 8,
    protected: false,
  };
  const hand: ISlicePiece = { ...gun, lo: [16, 16, 24], hi: [21, 17, 28] };
  expect(clearTrimBox(gun, [gun, hand])).toBe(false);
  expect(clearTrimBox(gun, [gun, { ...hand, hi: [20.9, 17, 28] }])).toBe(true);
  expect(clearTrimBox(gun, [gun, { ...hand, shell: 2 }])).toBe(true);
});

function landmarks(
  body: readonly IMiniatureSurface[],
  sign: number,
  under: boolean,
) {
  const hand = new Set<string>(),
    muzzle = new Set<string>();
  for (const s of body) {
    if (s.group !== G.Upper) continue;
    for (const i of s.indices) {
      const x = sign * s.positions[i * 3],
        y = s.positions[i * 3 + 1],
        z = s.positions[i * 3 + 2];
      if (
        under
          ? x > 11 && y > 11.5 && z > 23 && z < 28
          : x > 16 && x < 20.5 && y > 16 && z > 24 && z < 29
      )
        hand.add(pointKey(x, y, z));
      if (under ? x > 12 && y > 14 && z < 22.6 : x > 20.8 && y > 18 && z < 32)
        muzzle.add(pointKey(x, y, z));
    }
  }
  return { hand, muzzle };
}

for (const [ref, model, sides] of [
  [
    'thunderbolt-iic-unknown',
    'thunderbolt-iic-standard',
    [
      [L.LEFT_ARM, -15.67, 18.47, 19.91, -0.16, -0.115],
      [L.RIGHT_ARM, 14.83, 18.62, 19.81, 0.12, -0.12],
    ],
  ],
  [
    'thunderbolt-tdr-5s',
    'thunderbolt-primitive',
    [[L.RIGHT_ARM, 23.67, 22.91, 26.01, 0.064, -0.217]],
  ],
] as const) {
  itWithModels(
    'removes the fused arm lasers without cutting the fists of ' + model,
    async () => {
      const {
        jobs: [job],
        recipes,
        directory,
      } = readGalleryJobs([ref]);
      const rosters = new Map<string, IGalleryRoster>();
      for (const variant of job.body.variantIds)
        rosters.set(variant, await readGalleryRoster(variant, C.BIPED));
      const print = selectGalleryPrint(job, recipes, rosters, directory);
      expect(print.asset.id).toBe(model);
      const loadout = rosters.get(print.stockId)!.loadout;
      for (const { original, strip, paired } of [print.studio, print.board]) {
        const { refined } = galleryCutPlan(strip.surfaces, print.geometry);
        const seats = fitBarrels(
          paired,
          fitGallerySeats(
            strip.surfaces,
            print.geometry,
            refined,
            strip.removals,
          ),
        );
        for (const [location, x, y, z, dx, dz] of sides) {
          const active = paired.filter((r) => r.location === location);
          expect(active).toHaveLength(1);
          const [gun] = active;
          expect(gun).toMatchObject({ kind: 'trim', rear: false });
          expect(gun.capTriangles).toBeGreaterThan(0);
          expect(gun.axis?.frame.origin[0]).toBeCloseTo(x, 1);
          expect(gun.axis?.frame.origin[1]).toBeCloseTo(y, 1);
          expect(gun.axis?.frame.origin[2]).toBeCloseTo(z, 1);
          expect(gun.axis?.frame.forward[0]).toBeCloseTo(dx, 2);
          expect(gun.axis?.frame.forward[2]).toBeCloseTo(dz, 2);
          expect(
            seats.filter(
              (seat) =>
                seat.location === location && matchesBarrel(seat, gun.axis!),
            ),
          ).toHaveLength(1);
          const before = landmarks(original, Math.sign(x), sides.length === 2);
          const after = landmarks(
            strip.surfaces,
            Math.sign(x),
            sides.length === 2,
          );
          expect(before.hand.size).toBeGreaterThan(10);
          expect(before.muzzle.size).toBeGreaterThan(10);
          expect(after.hand).toEqual(before.hand);
          expect(after.muzzle.size).toBe(0);
        }
        const lower = (body: readonly IMiniatureSurface[]) =>
          surfaceDigest(body.filter((s) => s.group === G.Lower));
        expect(lower(strip.surfaces)).toEqual(lower(original));
        const wrong = [
          {
            name: 'Medium Laser',
            equipmentId: 'medium-laser',
            instanceId: 'wrong',
            location: L.RIGHT_ARM,
            isRearMounted: false,
          },
        ];
        const alternatives: IMiniatureMount[][] = [
          wrong,
          loadout
            .filter((m) => m.location === L.RIGHT_ARM)
            .map((m) => ({ ...m, isRearMounted: true })),
        ];
        if (sides.length === 2)
          alternatives.push(loadout.filter((m) => m.location === L.RIGHT_ARM));
        for (const weapons of alternatives) {
          const result = stripGalleryWeapons(original, print.geometry, weapons);
          expect(result.removals).toEqual([]);
          expect(surfaceDigest(result.surfaces)).toEqual(
            surfaceDigest(original),
          );
        }
      }
    },
    60000,
  );
}
