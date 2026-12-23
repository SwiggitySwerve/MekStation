/**
 * The artist's own cut-out gun, scaled to the table, gets the same cover
 * plate as a module when it leaves the cut face of the body showing.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import { surfaceDigest } from '@/components/gameplay/miniatureAssets/surfaces';
import { MountLevel } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { IDENTITY_FRAME } from '@/components/gameplay/miniatureHierarchy/frames';
import {
  HardpointAnchorKind,
  HardpointFacing,
  type ISeatHardpoint,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { SectionId } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation } from '@/types/construction/CriticalSlotAllocation';

import { stockPieceHardware } from '../gallery/stockPieces';

const sizing = { tonnage: 55 };

const piece: IMiniatureSurface[] = [
  {
    group: G.Upper,
    material: M.Frame,
    positions: Float32Array.from([0, 0, 0, 1, 0, 0, 0, 1, 1]),
    normals: Float32Array.from([0, 0, 1, 0, 0, 1, 0, 0, 1]),
    indices: Uint32Array.from([0, 1, 2]),
  },
];

function seat(half: number): ISeatHardpoint {
  return {
    id: 'arm',
    section: SectionId.RIGHT_FOREARM,
    location: MechLocation.RIGHT_ARM,
    facing: HardpointFacing.FRONT,
    group: G.Upper,
    anchor: {
      kind: HardpointAnchorKind.SEAT,
      seatId: 'arm',
      rest: { ...IDENTITY_FRAME, scale: 2 },
    },
    barrelFit: { width: half, height: half, front: 3 },
    coverPlate: {
      points: [-3, 0, -3, 3, 0, -3, 3, 0, 3, -3, 0, 3],
      triangles: [0, 2, 1, 0, 3, 2],
    },
  };
}

function supports(at: ISeatHardpoint) {
  const hardware = stockPieceHardware(
    { pieces: new Map([['gun', piece]]), level: MountLevel.Board } as never,
    new Map([
      [
        at,
        {
          instanceId: 'gun',
          style: 'laser.s2' as const,
          surfaceHash: surfaceDigest(piece),
        },
      ],
    ]),
  );
  return hardware(at, ['laser.s2'], MountLevel.Board, sizing).supports;
}

it('plates the cut face around a scaled artist gun which is thinner', () => {
  expect(supports(seat(3))).toHaveLength(1);
});

it('adds nothing around a scaled artist gun about as thick as the print', () => {
  expect(supports(seat(1))).toEqual([]);
});
