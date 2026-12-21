/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import type { ISeatHardpoint } from '@/components/gameplay/miniatureHierarchy/hardpoints';

import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import { galleryCutPlan } from '../gallery/cuts';
import { detailComparison } from '../gallery/registration';
import { fitGallerySeats, seatContact } from '../gallery/seats';
import { frontFace } from '../gallery/stripCandidates';
import { galleryEyes, stripMesh } from '../gallery/stripMesh';
import { galleryPrintFixture } from './galleryPrint.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

for (const sample of [
  {
    id: 'rokurokubi-rk-4k',
    print: 'rokurokubi-rk-4t',
    ornament: 'banner',
    seats: ['rt-front'],
  },
  {
    id: 'rifleman-rfl-1n',
    print: 'rifleman-primitive-50-t',
    ornament: 'radar',
    seats: ['lt-front', 'rt-front'],
  },
]) {
  itWithModels(
    'keeps unmarked front torso guns below the ' +
      sample.ornament +
      ' on both artist meshes',
    async () => {
      const print = await galleryPrintFixture(sample.id)();
      expect(print.asset.id).toBe(sample.print);
      const { geometry } = print;
      let previous: ISeatHardpoint[] = [];
      for (const level of ['studio', 'board'] as const) {
        const { strip, cutPlan } = print[level];
        const { surfaces, removals } = strip;
        const { refined: cuts } = cutPlan ?? galleryCutPlan(surfaces, geometry);
        const seats = fitGallerySeats(
          surfaces,
          geometry,
          cuts,
          removals,
          previous,
        );
        const selected = (rows: ISeatHardpoint[]) =>
          rows.filter((s) => sample.seats.includes(s.id));
        const front = selected(seats);
        expect(front).toHaveLength(sample.seats.length);
        const { eye } = galleryEyes(surfaces, G.Upper);
        const stripped = segmentBodySurfaces(
          surfaces,
          [S.HEAD, S.LEFT_UPPER_ARM, S.RIGHT_UPPER_ARM],
          cuts,
        );
        const armor = stripMesh(stripped.surfaces, G.Upper);
        for (const seat of front) {
          const [x, y, z] = seatContact(seat);
          expect(z).toBeLessThan(eye.hi[2] + 1);
          expect(z).toBeGreaterThan(eye.lo[2] - 1);
          expect(y).toBeGreaterThan(2);
          expect(frontFace(armor, undefined, x, z, 1).depth).toBeCloseTo(y, 3);
          expect(seat.anchor.rest.forward).toEqual([0, 1, 0]);
        }
        if (previous.length)
          expect(
            detailComparison(selected(previous), front).every((d) => !d.issue),
          ).toBe(true);
        else {
          // An actual measured collar high on the print takes precedence.
          const old =
            sample.ornament === 'banner'
              ? ([4.898, 0.047, 35.477] as const)
              : ([8.422, 0.9, 43.028] as const);
          const marked = fitGallerySeats(surfaces, geometry, cuts, [
            ...removals,
            { ...removals[0], location: L.RIGHT_TORSO, center: old },
          ]);
          const known = seatContact(marked.find((s) => s.id === 'rt-front')!);
          expect(known[2]).toBeCloseTo(old[2], 1);
        }
        previous = seats;
      }
    },
    90000,
  );
}
