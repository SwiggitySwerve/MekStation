/**
 * The same weapon on one mech has one length in the offline tools too: a gun
 * without a barrel of its own is drawn as long as its twin's.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import { placedSizing } from '@/components/gameplay/miniatureAssets/loadoutSizing';
import { groupBounds } from '@/components/gameplay/miniatureAssets/surfaces';
import {
  MountLevel,
  transformByFrame,
} from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { invertFrame } from '@/components/gameplay/miniatureHierarchy/frames';
import {
  ChassisSource,
  HardpointAnchorKind,
  HardpointFacing,
  HEEL_INSET,
  type ISeatHardpoint,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import type { GalleryTable } from '../gallery/refine';

import { matchesShieldSource } from '../gallery/shieldAssembly';
import { recoverShoulderShroud } from '../gallery/shoulderShroud';
import { verifiedStockAdjustment } from '../gallery/stockAdjustment';
import { bindStockPieces } from '../gallery/stockPieces';
import { tableSized } from '../gallery/tableSized';
import { seatHardware } from '../meshMemory';

jest.mock('../gallery/tableSized', () => ({
  tableSized: jest.fn(
    jest.requireActual('../gallery/tableSized').tableSized as () => unknown,
  ),
}));
jest.mock('../gallery/shoulderShroud', () => ({
  recoverShoulderShroud: jest.fn(),
}));
const mockHardware = jest.fn();
jest.mock('../gallery/stockAdjustmentFamilies', () => ({
  families: [
    { reference: 'donor', ids: ['variant'], resolve: () => mockHardware },
  ],
}));

const STYLE = 'laser.s2' as const;
const TONNAGE = 55;

function seat(
  id: 'ra' | 'la',
  location: L,
  section: S,
  x: number,
  front?: number,
): ISeatHardpoint {
  return {
    id,
    section,
    location,
    facing: HardpointFacing.FRONT,
    group: G.Upper,
    anchor: {
      kind: HardpointAnchorKind.SEAT,
      seatId: id,
      rest: {
        origin: [x, 0, 0],
        forward: [0, 1, 0],
        up: [0, 0, 1],
        scale: 1,
      },
    },
    ...(front ? { barrelFit: { width: 1, height: 1, front } } : {}),
  };
}
/** Only the left gun has a barrel, so the right one takes its length. */
const taker = seat('ra', L.RIGHT_ARM, S.RIGHT_FOREARM, 10);
const giver = seat('la', L.LEFT_ARM, S.LEFT_FOREARM, -10, 9);
const seats = [taker, giver];
const placements = seats.map((s) => ({
  instanceId: s.id,
  hardpointId: s.id,
  section: s.section,
  style: STYLE,
}));
const weapons = seats.map((s) => ({
  instanceId: s.id,
  location: s.location,
  isRearMounted: false,
  style: STYLE,
}));
const table: GalleryTable = {
  version: 1,
  chassisId: 'print',
  source: ChassisSource.GALLERY_CANDIDATE,
  configuration: C.BIPED,
  sections: [S.RIGHT_FOREARM, S.LEFT_FOREARM],
  joints: [],
  hardpoints: seats,
  sectionCuts: [],
};

/** The length which the rule gives the gun without a barrel. */
function ruled(): number {
  const sizing = { tonnage: TONNAGE, chassisId: table.chassisId };
  const reach = placedSizing(seats, placements, sizing)(taker).twinReach;
  expect(reach).toBeDefined();
  return reach!;
}

/** How far a drawn gun reaches in front of its seat. */
const drawn = (at: ISeatHardpoint, surfaces: readonly IMiniatureSurface[]) =>
  groupBounds(transformByFrame(surfaces, invertFrame(at.anchor.rest)), G.Upper)
    .hi[1];

/** A printed gun of another length, around the seat. */
function print({ anchor }: ISeatHardpoint): IMiniatureSurface[] {
  const [x] = anchor.rest.origin;
  const corners = Array.from({ length: 8 }, (_, i) => [
    x + (i & 1 ? 1 : -1),
    i & 2 ? 3 : -1,
    i & 4 ? 1 : -1,
  ]);
  const faces = [
    [0, 2, 3, 1],
    [4, 5, 7, 6],
    [0, 1, 5, 4],
    [2, 6, 7, 3],
    [0, 4, 6, 2],
    [1, 3, 7, 5],
  ];
  return [
    {
      group: G.Upper,
      material: M.Armor,
      positions: new Float32Array(corners.flat()),
      normals: new Float32Array(24),
      indices: new Uint32Array(
        faces.flatMap(([a, b, c, d]) => [a, b, c, a, c, d]),
      ),
    },
  ];
}

it('gives a kept artist stock piece the length of its twin', () => {
  jest
    .mocked(recoverShoulderShroud)
    .mockReturnValue({ surfaces: print(taker), openings: 1 });
  const binding = bindStockPieces({
    stockId: 'print',
    asset: {
      id: 'print',
      designId: 'print',
      board: { triangles: 12, sha256: 'x' },
    } as never,
    level: MountLevel.Board,
    table,
    original: print(taker),
    paired: [
      {
        location: taker.location,
        rear: false,
        center: [10, HEEL_INSET, 0],
        width: 2,
        height: 2,
        stockPiece: { style: STYLE, shroud: true },
      } as never,
    ],
    placements,
    tonnage: TONNAGE,
  });
  expect(binding!.parts.map((p) => p.key)).toEqual(['ra']);
  expect(drawn(taker, binding!.parts[0].surfaces)).toBeCloseTo(ruled(), 2);
});

it('gives a replayed stock adjustment the length of its twin', () => {
  mockHardware.mockImplementation(seatHardware);
  const fit = {
    carrierHash: 'a'.repeat(64),
    stockHash: 'b'.repeat(64),
    hardwareHash: 'c'.repeat(64),
    hardpointIds: seats.map((s) => s.id),
  };
  const level = { surfaceHash: fit.carrierHash, table };
  verifiedStockAdjustment(
    {
      tonnage: TONNAGE,
      referenceId: 'donor',
      modelId: 'print',
      stockId: 'donor',
      selection: { identified: false },
      levels: { board: level, studio: level } as never,
    },
    {
      stockId: 'variant',
      clear: true,
      studio: [],
      board: [],
      weapons,
      stockAdjustment: { board: fit, studio: fit },
    },
  );
  const call = mockHardware.mock.calls.findIndex(([at]) => at === taker);
  const [gun] = mockHardware.mock.results[call].value.weapons;
  expect(drawn(taker, gun)).toBeCloseTo(ruled(), 2);
});

it('gives the guns of a shield print the length of their twin', () => {
  const shell = { lo: [0, 0, 0], hi: [1, 1, 1], triangles: [] };
  const part = print(taker);
  const raw = {
    body: part,
    guns: seats.map((s) => ({ seat: s, surfaces: print(s) })),
    axe: shell,
    guard: shell,
    shaft: part,
    plate: part,
    grip: {},
    adjusted: { tool: part },
    armCuts: [],
  };
  const proof = {
    table,
    hatchet: { instanceId: 'axe', continuousGap: 1 },
    shield: { instanceId: 'shield', continuousGap: 1 },
    inputHash: 'x',
  };
  jest.mocked(tableSized).mockClear();
  matchesShieldSource(
    raw as never,
    proof as never,
    weapons as never,
    MountLevel.Board,
    TONNAGE,
  );
  const call = jest
    .mocked(tableSized)
    .mock.calls.findIndex(([, at]) => at === taker);
  const { surfaces } = jest.mocked(tableSized).mock.results[call].value;
  expect(drawn(taker, surfaces)).toBeCloseTo(ruled(), 2);
});
