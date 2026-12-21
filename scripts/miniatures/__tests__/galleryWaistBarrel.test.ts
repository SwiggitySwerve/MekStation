/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import { surfaceDigest } from '@/components/gameplay/miniatureAssets/surfaces';
import { IDENTITY_FRAME } from '@/components/gameplay/miniatureHierarchy/frames';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import type { IRemoval } from '../gallery/types';

import { stripWaistBarrel } from '../gallery/stripWaistBarrel';

// Each half has its own cap at z=5, as in the converted print. The four
// side walls meet there with opposite winding, including across paint seams.
function wedge(
  group: G,
  x: number,
  y: number,
  z: number,
  height: number,
): IMiniatureSurface {
  const positions = Float32Array.from([
    x - 0.25,
    y - 0.5,
    z,
    x + 0.25,
    y - 0.5,
    z,
    x + 0.25,
    y + 0.5,
    z,
    x - 0.25,
    y + 0.5,
    z,
    x,
    y,
    z + height,
  ]);
  const sides = [0, 1, 4, 1, 2, 4, 2, 3, 4, 3, 0, 4, 0, 2, 1, 0, 3, 2];
  return {
    group,
    material: M.Armor,
    positions,
    normals: new Float32Array(positions.length),
    indices: Uint32Array.from(height < 0 ? sides.reverse() : sides),
  };
}
const upper = wedge(G.Upper, 0, 4.5, 5, 0.5);
const tip = wedge(G.Lower, 0, 4.5, 5, -0.25);
const base = wedge(G.Lower, 0, 0, 5, -5);
const chest = wedge(G.Upper, 0, 0, 5, 5);
const body = [base, chest, tip];
const measurement: IRemoval = {
  location: L.CENTER_TORSO,
  rear: false,
  kind: 'trim',
  center: [0, 2, 5.25],
  width: 1.5,
  height: 1.5,
  reach: 3,
  axis: {
    frame: { ...IDENTITY_FRAME, origin: [0, 5, 5.25] },
    width: 1.25,
    height: 1.25,
    reach: 3,
  },
  removedTriangles: 6,
  capTriangles: 2,
};

describe('stock barrel split by the conversion waist', () => {
  it('accounts for the isolated tip and leaves every retained face unchanged', () => {
    const before = surfaceDigest(body);
    const result = stripWaistBarrel(body, [upper], [measurement]);
    expect(result?.removals).toEqual([
      { ...measurement, removedTriangles: 12, waistTriangles: 6 },
    ]);
    expect(surfaceDigest(result!.surfaces)).toBe(surfaceDigest([base, chest]));
    expect(surfaceDigest(body)).toBe(before);
  });
  it.each(['missing', 'reverse', 'duplicate'])(
    'rejects a %s seam edge with the same rim vertices',
    (kind) => {
      const indices = [...upper.indices];
      if (kind === 'missing') indices.splice(0, 3);
      if (kind === 'reverse')
        [indices[0], indices[1]] = [indices[1], indices[0]];
      if (kind === 'duplicate') indices.push(...indices.slice(0, 3));
      expect(
        stripWaistBarrel(
          body,
          [{ ...upper, indices: Uint32Array.from(indices) }],
          [measurement],
        ),
      ).toBeUndefined();
    },
  );
  it('retains paint-protected pieces, feet and parts still attached elsewhere', () => {
    expect(
      stripWaistBarrel(
        [base, chest, { ...tip, material: M.Helmet }],
        [upper],
        [measurement],
      ),
    ).toBeUndefined();
    expect(
      stripWaistBarrel([chest, tip], [upper], [measurement]),
    ).toBeUndefined();
    for (const group of [G.Lower, G.Upper]) {
      const brace = wedge(
        group,
        0.12,
        4.5,
        group === G.Lower ? 4.9 : 5,
        group === G.Lower ? -0.4 : 0.4,
      );
      expect(
        stripWaistBarrel([...body, brace], [upper], [measurement]),
      ).toBeUndefined();
    }
  });
  it('requires a unique measured trim and complete containment within its length and radius', () => {
    const axis = measurement.axis!;
    for (const changed of [
      { ...measurement, axis: undefined, supportAxis: axis },
      { ...measurement, axis: { ...axis, reach: 0.9 } },
      {
        ...measurement,
        axis: {
          ...axis,
          frame: { ...axis.frame, origin: [0.6, 5, 5.25] as const },
        },
      },
      { ...measurement, kind: 'shell' as const },
    ])
      expect(stripWaistBarrel(body, [upper], [changed])).toBeUndefined();
    expect(
      stripWaistBarrel(body, [upper], [measurement, measurement]),
    ).toBeUndefined();
    expect(
      stripWaistBarrel(
        [...body, wedge(G.Lower, 0.75, 4.5, 5, -0.25)],
        [upper, wedge(G.Upper, 0.75, 4.5, 5, 0.5)],
        [{ ...measurement, width: 2.5 }],
      ),
    ).toBeUndefined();
  });
});
