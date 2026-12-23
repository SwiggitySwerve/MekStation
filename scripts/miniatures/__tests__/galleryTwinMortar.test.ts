/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { Vector3 } from 'three';

import type { ISeatHardpoint } from '@/components/gameplay/miniatureHierarchy/hardpoints';

import { groupBounds } from '@/components/gameplay/miniatureAssets/surfaces';
import {
  MountLevel,
  sculpt,
  surfaces,
} from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { sculptModule } from '@/components/gameplay/miniatureAssets/weapons';
import { gunFactors } from '@/components/gameplay/miniatureAssets/weaponSize';
import {
  applyFrame,
  frameErrors,
} from '@/components/gameplay/miniatureHierarchy/frames';
import {
  HardpointAnchorKind,
  HardpointFacing,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { SectionId } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation } from '@/types/construction/CriticalSlotAllocation';

import type { ICandidate } from '../gallery/stripCandidates';
import type { IRemoval } from '../gallery/types';

import { stockAlignment } from '../gallery/alignment';
import { barrelAxis, barrelSupport } from '../gallery/barrelAxis';
import { fitBarrels, pairedBarrel, pairedEnvelope } from '../gallery/barrels';
import { HEEL_INSET } from '../gallery/seats';
import { stripMesh } from '../gallery/stripMesh';
import { twinMortarFrame } from '../gallery/twinMortar';

/** The Antlion LK-3D, which carries this mortar. Its tonnage sets every
 * gun's size. */
const TONNAGE = 45;

type Shape =
  | 'intact'
  | 'sparse'
  | 'single'
  | 'different'
  | 'skewed'
  | 'splitEdge'
  | 'bentEdge';
function fixture(shape: Shape = 'intact', sign = 1, roll = 0) {
  const positions: number[] = [],
    indices: number[] = [];
  const length = 6.3,
    spacing = 2.12;
  const pitch = (40 * Math.PI) / 180;
  const direction = (angle: number) =>
    new Vector3(0, sign * Math.cos(angle), Math.sin(angle));
  const forward = direction(pitch);
  const right = new Vector3(sign, 0, 0).applyAxisAngle(forward, roll);
  const up = right.clone().cross(forward);
  const tube = (side: number) => {
    const f = direction(shape === 'skewed' && side > 0 ? pitch + 0.12 : pitch);
    const center = right.clone().multiplyScalar((side * spacing) / 2);
    const start = positions.length / 3;
    const sparse =
      shape === 'sparse' || shape === 'splitEdge' || shape === 'bentEdge';
    const count = shape === 'sparse' ? 8 : sparse ? 6 : 24;
    const ring = (d: number, r: number) => {
      const j = positions.length / 3;
      for (let i = 0; i < count; i++) {
        const a = (2 * Math.PI * i) / count;
        const edge =
          (shape === 'splitEdge' || shape === 'bentEdge') &&
          d === length &&
          i === 1;
        const radius = edge ? r * (shape === 'splitEdge' ? 0.5 : 0.47) : r;
        const p = center
          .clone()
          .addScaledVector(f, d)
          .addScaledVector(right, radius * Math.cos(a))
          .addScaledVector(right.clone().cross(f), radius * Math.sin(a));
        positions.push(...p.toArray());
        if (j !== start) {
          const b = j + i,
            c = j + ((i + 1) % count);
          indices.push(b - count, b, c, c, c - count, b - count);
        }
      }
    };
    ring(-1.5, 0.75);
    ring(length - 0.35, 0.75);
    ring(length, shape === 'different' && side > 0 ? 0.38 : 0.55);
    if (!sparse) {
      ring(length, 0.42);
      ring(length - 0.12, 0.42);
      ring(length - 0.12, 0);
    } else ring(length - 0.12, 0);
    return start;
  };
  const left = tube(-1);
  if (shape !== 'single') {
    const other = tube(1);
    indices.push(left, left + 1, other);
  }
  const mesh = stripMesh(
    [
      {
        group: G.Upper,
        material: M.Armor,
        positions: Float32Array.from(positions),
        normals: new Float32Array(positions.length),
        indices: Uint32Array.from(indices),
      },
    ],
    G.Upper,
  );
  const reach = sign === 1 ? mesh.shells[0].hi[1] : -mesh.shells[0].lo[1];
  const c: ICandidate = {
    kind: 'trim',
    shell: 0,
    center: [0, 0, 0],
    lo: [-2.1, sign === 1 ? 0 : -reach, -2],
    hi: [2.1, sign === 1 ? reach : 0, 6],
    reach,
    width: 3.62,
    height: 1.5 / Math.cos(pitch),
    ring: { lo: [-1.81, 0, -1.1], hi: [1.81, 0, 1.1] },
    twin: true,
  };
  const twin = twinMortarFrame(mesh, c, sign);
  const root: IRemoval = {
    kind: c.kind,
    location: MechLocation.LEFT_TORSO,
    rear: sign === -1,
    center: c.center,
    width: c.width,
    height: c.height,
    reach,
    removedTriangles: indices.length / 3,
    capTriangles: 8,
    twin,
  };
  return { mesh, c, twin, root, forward, up, length, spacing };
}

describe('twin mortar observation', () => {
  it('requires an identified two-cap trim on unprotected geometry', () => {
    const { mesh, c } = fixture();
    expect(twinMortarFrame(mesh, { ...c, twin: false }, 1)).toBeUndefined();
    expect(twinMortarFrame(mesh, { ...c, kind: 'shell' }, 1)).toBeUndefined();
    expect(twinMortarFrame(mesh, { ...c, openings: 2 }, 1)).toBeUndefined();
    expect(
      twinMortarFrame({ ...mesh, protectedFaces: new Set([1]) }, c, 1),
    ).toBeUndefined();
  });
  it('recognizes an exact subdivision of a rim chord, but rejects a displaced vertex', () => {
    expect(fixture('splitEdge').twin).toBeDefined();
    expect(fixture('bentEdge').twin).toBeUndefined();
  });
  it.each([1, -1])(
    'preserves pitch, roll and both contacts facing %s without inventing a single barrel',
    (sign) => {
      const { mesh, c, twin, forward, up, spacing, length } = fixture(
        'intact',
        sign,
        0.04,
      );
      expect(barrelAxis(mesh, c, sign)).toBeUndefined();
      expect(barrelSupport(mesh, c, sign)).toBeUndefined();
      expect(twin).toBeDefined();
      expect(frameErrors(twin!.frame)).toEqual([]);
      expect(
        new Vector3(...twin!.frame.forward).distanceTo(forward),
      ).toBeLessThan(1e-4);
      expect(new Vector3(...twin!.frame.up).distanceTo(up)).toBeLessThan(1e-4);
      expect(twin!.separation).toBeCloseTo(spacing, 4);
      expect(twin!.reach).toBeCloseTo(length, 4);
      for (const mouth of twin!.mouths) {
        expect(mouth.root[1]).toBeCloseTo(0, 4);
        expect(mouth.radius).toBeCloseTo(0.55, 4);
        expect(mouth.aperture).toBeCloseTo(0.42, 4);
      }
    },
  );
  it.each(['single', 'different', 'skewed'] as const)(
    'withholds a %s observation',
    (shape) => {
      expect(fixture(shape).twin).toBeUndefined();
    },
  );
  it('requires a real aperture in both studio tubes and independent corroboration at board level', () => {
    const high = fixture().root,
      low = fixture('sparse').root;
    expect(low.twin).toBeDefined();
    expect(pairedBarrel(low, high)).toBeUndefined();
    expect(pairedEnvelope(low, high)?.twin).toBe(high.twin);
    expect(high.twin).toBeDefined();
    expect(pairedEnvelope(high, low)?.twin).toBeUndefined();
    expect(
      pairedEnvelope({ ...low, twin: undefined }, high)?.twin,
    ).toBeUndefined();
    const bad = {
      ...low,
      twin: { ...low.twin!, separation: low.twin!.separation + 0.3 },
    };
    expect(pairedEnvelope(bad, high)?.twin).toBeUndefined();
    const [a, b] = low.twin!.mouths;
    const shift = {
      ...low,
      twin: { ...low.twin!, mouths: [a, { ...b, root: [0, 0, 0] }] as const },
    };
    expect(pairedEnvelope(shift, high)?.twin).toBeUndefined();
    const turned = {
      ...low,
      twin: {
        ...low.twin!,
        frame: { ...low.twin!.frame, up: [1, 0, 0] as const },
      },
    };
    expect(pairedEnvelope(turned, high)?.twin).toBeUndefined();
  });
  it('places the actual mortar with the verified pitch and flags the two versus four opening mismatch', () => {
    const high = fixture().root,
      low = fixture('sparse').root;
    const root = { ...high, envelope: pairedEnvelope(low, high) };
    const seat: ISeatHardpoint = {
      id: 'lt-front',
      group: G.Upper,
      location: high.location,
      section: SectionId.LEFT_TORSO,
      facing: HardpointFacing.FRONT,
      anchor: {
        kind: HardpointAnchorKind.SEAT,
        seatId: 'lt-front',
        rest: {
          origin: [0, -HEEL_INSET, 0],
          forward: [0, 1, 0],
          up: [0, 0, 1],
          scale: 1,
        },
      },
    };
    const [fit] = fitBarrels([root], [seat]);
    expect(fit.barrelFit!.estimated).toBe(true);
    expect(fit.anchor.rest.forward).toEqual(high.twin!.frame.forward);
    expect(
      new Vector3(...applyFrame(fit.anchor.rest, [0, HEEL_INSET, 0])).length(),
    ).toBeLessThan(1e-5);
    const report = (seated: ISeatHardpoint) =>
      stockAlignment({
        level: MountLevel.Studio,
        sizing: { tonnage: TONNAGE },
        seats: [seated],
        paired: [root],
        details: [],
        loadout: [
          {
            instanceId: 'm',
            name: 'Mech Mortar 4 (Clan)',
            equipmentId: 'clan-mech-mortar-4',
            location: high.location,
          },
        ],
        placements: [
          {
            instanceId: 'm',
            hardpointId: fit.id,
            style: 'artillery.mortar.s2.r4',
            section: fit.section,
          },
        ],
      })[0];
    const check = report(fit);
    expect(check.pitch).toBeCloseTo(40, 3);
    // An estimated barrel gives no length: the mortar has the table's, and
    // its breech sits HEEL_INSET behind the face.
    const { hi } = groupBounds(
      surfaces(
        sculpt(MountLevel.Studio, (f) =>
          sculptModule(f, 'artillery.mortar.s2.r4'),
        ),
      ),
      G.Upper,
    );
    const { along } = gunFactors('artillery.mortar.s2.r4', {
      tonnage: TONNAGE,
    });
    expect(check.depth).toBeCloseTo(hi[1] * along - HEEL_INSET, 3);
    expect(check.source).toBe('Twin mortar frame');
    expect(check.issue).toContain('2 artist openings');
    expect(check.issue).toContain('4 replacement openings');
    const moved = report({ ...fit, anchor: seat.anchor });
    expect(moved.source).toBe('Barrel envelope');
    expect(moved.issue).toContain('Twin mortar frame shifted');
    expect(moved.issue).toContain('4 replacement openings');
  });
});
