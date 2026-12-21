/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { Vector3 } from 'three';

import { describeWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { IDENTITY_FRAME } from '@/components/gameplay/miniatureHierarchy/frames';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import type { Face } from '../gallery/barrelAxis';
import type { IRemoval } from '../gallery/types';

import { pairedBarrel } from '../gallery/barrels';
import { jacketAxis } from '../gallery/pairedJacket';
import { galleryPrintFixture } from './galleryPrint.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

const root = (height: number): IRemoval => ({
  kind: 'shell',
  location: L.RIGHT_TORSO,
  rear: false,
  center: [12, 0, 20],
  reach: 10,
  width: 2.5,
  height: 3.2,
  removedTriangles: 300,
  capTriangles: 0,
  axis: {
    frame: { ...IDENTITY_FRAME, origin: [12, 10, 20] },
    width: 2,
    height,
    reach: 10,
  },
});

// A hexagonal jacket with a tall inboard flat. On the reduced mesh only
// the two ends of the upper ridge survive outside that flat.
function casing(detailed: boolean, top = 1.3, bottom = -1.3) {
  const ring = (y: number, intact: boolean) =>
    [
      [-1, 1],
      [-0.5, intact ? top : 0.8],
      [1, 0.3],
      [1, -0.3],
      [-0.5, detailed ? bottom : -0.8],
      [-1, -1],
    ].map(([x, z]) => new Vector3(x + 12, y, z + 20));
  const stations = [
    ring(1.2, true),
    ring(3, detailed),
    ring(8, detailed),
    ring(9.6, true),
  ];
  const faces: Face[] = [];
  for (let i = 1; i < stations.length; i++) {
    const a = stations[i - 1],
      b = stations[i];
    for (let j = 0; j < a.length; j++) {
      const k = (j + 1) % a.length;
      faces.push([a[j], a[k], b[j]], [b[j], a[k], b[k]]);
    }
  }
  return faces;
}

describe('paired ridge evidence', () => {
  const high = root(2.6),
    low = root(2);
  const coarse = casing(false),
    fine = casing(true);

  it('uses the preserved ridge to measure height without changing either observation', () => {
    expect(pairedBarrel(low, high)).toBeUndefined();
    expect(jacketAxis(low, high, coarse, fine)).toBe(high.axis);
    expect(low.axis!.height).toBe(2);
  });

  it('requires both board ridge endpoints and the opposite studio ridge', () => {
    for (const y of [1.2, 9.6]) {
      const clipped = casing(false);
      for (const p of new Set(clipped.flat()))
        if (p.y === y && p.z > 21) p.z = 21;
      expect(jacketAxis(low, high, clipped, fine)).toBeUndefined();
    }
    expect(
      jacketAxis(low, high, coarse, casing(true, 1.3, -1)),
    ).toBeUndefined();
    // The same box and midpoint can conceal a skewed lower peak.
    const skewed = casing(true);
    for (const p of new Set(skewed.flat())) if (p.z < 19) p.x += 0.2;
    expect(jacketAxis(low, high, coarse, skewed)).toBeUndefined();
    expect(jacketAxis(low, high, casing(false, 1.25), fine)).toBeUndefined();
  });

  it('rejects a shifted muzzle even with intact casing evidence', () => {
    const axis = low.axis!;
    const shifted: IRemoval = {
      ...low,
      axis: { ...axis, frame: { ...axis.frame, origin: [12.25, 10, 20] } },
    };
    expect(jacketAxis(shifted, high, coarse, fine)).toBeUndefined();
  });
});

describeWithModels('Trebaruna Gauss jacket', () => {
  const print = galleryPrintFixture('trebaruna-tr-xb', C.QUAD);

  it('fits the measured shaft and preserves each original cut and observed height', async () => {
    const { studio, board } = await print();
    const target = (r: { location: L }) => r.location === L.RIGHT_TORSO;
    const high = studio.strip.removals.find(target)!;
    const low = board.strip.removals.find(target)!;
    expect(high.removedTriangles).toBe(973);
    expect(low.removedTriangles).toBe(134);
    expect(high.axis!.height).toBeCloseTo(2.166859, 5);
    expect(low.axis!.height).toBeCloseTo(1.74351, 5);
    expect(pairedBarrel(low, high)).toBeUndefined();
    for (const level of [studio, board]) {
      const fitted = level.paired.find(target)!;
      expect(fitted.axis).toEqual(high.axis);
      expect(fitted.envelope).toBeUndefined();
    }
  }, 90000);
});
