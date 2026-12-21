/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { Ray, Vector3 } from 'three';

import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type { ISeatHardpoint } from '@/components/gameplay/miniatureHierarchy/hardpoints';

import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import {
  rackShape,
  rackSleeves,
} from '@/components/gameplay/miniatureAssets/weapons/racks';
import {
  applyFrame,
  frameErrors,
} from '@/components/gameplay/miniatureHierarchy/frames';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import { quadFlankClearance } from '../gallery/quadFlankClearance';
import { fitGallerySeats, seatContact, type IChoice } from '../gallery/seats';
import { galleryPrintFixture } from './galleryPrint.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

const scorpion = galleryPrintFixture(
  'scorpion-scp-1n',
  C.QUAD,
  'scorpion-scp-1n',
);

it('moves only a blocked sleeve and leaves an unresolved or already clear fit unchanged', () => {
  const pitch = Math.PI / 12;
  const choice: IChoice = {
    score: 1,
    scale: 1,
    sample: {
      at: [0, 0, 0],
      location: L.LEFT_TORSO,
      section: S.LEFT_TORSO,
      group: G.Lower,
      incidence: 1,
      pixel: 0,
    },
    forward: [0, Math.cos(pitch), Math.sin(pitch)],
    up: [0, -Math.sin(pitch), Math.cos(pitch)],
  };
  const shape = rackShape({ variant: 'lrm', size: 3, rating: 20 });
  const { x, z, radius } = rackSleeves(shape)[15];
  // The tab lies within the outer sleeve but outside the recessed bore.
  function fit(offset: number, depth: number) {
    const frame = { ...choice, origin: choice.sample.at };
    const point = (dx: number, dz: number) =>
      applyFrame(frame, [x + dx, depth, z - offset * radius + dz]);
    const tab: IMiniatureSurface = {
      group: G.Lower,
      material: M.Armor,
      positions: new Float32Array([
        ...point(-0.01, 0),
        ...point(0.01, 0),
        ...point(0, 0.01),
      ]),
      normals: new Float32Array(9),
      indices: new Uint32Array([0, 1, 2]),
    };
    return quadFlankClearance([tab], pitch).aim(choice);
  }
  const raised = fit(0.9, shape.end + 1);
  expect(raised.forward[2]).toBeCloseTo(Math.sin((16 * Math.PI) / 180), 7);
  expect(raised.sample).toBe(choice.sample);
  expect(raised.scale).toBe(choice.scale);
  expect(fit(1.2, shape.end + 1)).toBe(choice);
  expect(fit(0.9, shape.end - 1)).toBe(choice);
  expect(fit(-0.5, shape.end + 1)).toBe(choice);
});

/** This point on the outer sleeve of the bottom-left LRM-20 tube grazed
 * the leg even after raising the bore enough to clear the inner opening. */
function hitsLeg(seat: ISeatHardpoint, body: readonly IMiniatureSurface[]) {
  const frame = seat.anchor.rest;
  const { end } = rackShape({ variant: 'lrm', size: 3, rating: 20 });
  const ray = new Ray(
    new Vector3(...applyFrame(frame, [-1.78, end, -1.21])),
    new Vector3(...frame.forward),
  );
  const a = new Vector3(),
    b = new Vector3(),
    c = new Vector3(),
    hit = new Vector3();
  for (const { positions, indices } of body)
    for (let i = 0; i < indices.length; i += 3) {
      a.fromArray(positions, 3 * indices[i]);
      b.fromArray(positions, 3 * indices[i + 1]);
      c.fromArray(positions, 3 * indices[i + 2]);
      if (ray.intersectTriangle(a, b, c, false, hit)) return true;
    }
  return false;
}

itWithModels(
  'clears the Scorpion raised leg with the whole LRM-20 sleeve without moving either measured heel',
  async () => {
    const print = await scorpion();
    let reference: ISeatHardpoint[] | undefined;
    for (const [level, y, z] of [
      [print.studio, 4.92729568, 14.15618762],
      [print.board, 4.8268347, 14.12926918],
    ] as const) {
      const { surfaces, removals } = level.strip;
      const seats = fitGallerySeats(
        surfaces,
        print.geometry,
        level.cutPlan!.refined,
        removals,
        reference,
      );
      const left = seats.find((s) => s.id === 'lt-front')!;
      const frame = left.anchor.rest;
      expect(hitsLeg(left, surfaces)).toBe(false);
      expect(frameErrors(frame)).toEqual([]);
      expect(frame.forward[2]).toBeCloseTo(Math.sin(Math.PI / 10), 7);
      expect(frame.scale).toBeCloseTo(0.44809816, 6);
      const contact = seatContact(left);
      expect(contact[0]).toBeCloseTo(-5.91564769, 6);
      expect(contact[1]).toBeCloseTo(y, 6);
      expect(contact[2]).toBeCloseTo(z, 6);
      const aft = seats.find((s) => s.id === 'lt-rear')!;
      expect(aft.anchor.rest.forward[2]).toBeCloseTo(Math.sin(Math.PI / 12), 7);
      reference = seats;
    }
  },
  60000,
);
