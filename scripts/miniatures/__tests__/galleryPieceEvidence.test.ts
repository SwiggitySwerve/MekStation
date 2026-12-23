/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { MountLevel } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { IDENTITY_FRAME } from '@/components/gameplay/miniatureHierarchy/frames';
import {
  HardpointAnchorKind,
  HardpointFacing,
  type ISeatHardpoint,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { SectionId } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation } from '@/types/construction/CriticalSlotAllocation';

import type { IMeasuredMouth } from '../gallery/stockPieces';

import { readGalleryJobs } from '../gallery/inputs';
import { prepareBody } from '../gallery/prepare';
import { verifyGalleryResult } from '../gallery/results';
import { createClearanceCheck } from '../gallery/verifyClearance';

/** The mech's tonnage sets every gun's size. */
const TONNAGE = 75;
const SIZING = { tonnage: TONNAGE };

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

const port: ISeatHardpoint = {
  id: 'port',
  group: MechPartGroup.Upper,
  section: SectionId.CENTER_TORSO,
  location: MechLocation.CENTER_TORSO,
  facing: HardpointFacing.FRONT,
  anchor: {
    kind: HardpointAnchorKind.SEAT,
    seatId: 'port',
    rest: IDENTITY_FRAME,
  },
};
const bore: IMeasuredMouth = {
  origin: [1, 2, 3],
  direction: [0, 1, 0],
  radius: 0.5,
};

function sample(mouth: IMeasuredMouth) {
  const check = createClearanceCheck([], MountLevel.Board, SIZING, () => ({
    supports: [],
    weapons: [[]],
    mouths: [mouth],
  }));
  return check.inspect({ seat: port, styles: ['laser.s2'] }).parts[0].rays;
}

it('takes one central and four rim samples on a measured port', () => {
  const rays = sample(bore);
  expect(rays).toHaveLength(5);
  expect(rays[0].origin.toArray()).toEqual([1, 2.003, 3]);
  expect(rays[1].origin.toArray()).toEqual([1.25, 2.003, 3]);
});

it.each([
  { radius: 0 },
  { radius: -1 },
  { radius: NaN },
  { radius: Infinity },
  { origin: [1, 2] },
  { origin: [0, 1, 2, 3] },
  { origin: [0, 1, NaN] },
  { direction: [0, 1] },
  { direction: [0, 1, 0, 0] },
  { direction: [0, NaN, 0] },
  { direction: [0, -1, 0] },
  { direction: [0, 1.3, 0] },
  { direction: [0, 1e-5, 1] },
])('rejects malformed or unsafe firing apertures %j', (change) => {
  expect(() => sample({ ...bore, ...change } as IMeasuredMouth)).toThrow(
    'Invalid measured firing aperture',
  );
});

type Level = Awaited<
  ReturnType<typeof prepareBody>
>['record']['levels']['board'];

async function fixture(id: string) {
  const {
    jobs: [job],
    recipes,
    directory,
  } = readGalleryJobs([id]);
  const result = await prepareBody(job, recipes, directory, false);
  const { record } = result;
  const { board } = record.levels;
  verifyGalleryResult(job, result, false);
  const reject = (
    change: Partial<Level>,
    {
      alignment,
      variants,
    }: Pick<typeof record, 'alignment' | 'variants'> = record,
    studio: Partial<Level> = {},
  ) => {
    const levels = {
      studio: { ...record.levels.studio, ...studio },
      board: { ...board, ...change },
    };
    expect(() =>
      verifyGalleryResult(
        job,
        {
          ...result,
          row: { ...result.row, alignment },
          record: { ...record, levels, alignment, variants },
        },
        false,
      ),
    ).toThrow('Wrong gallery piece for ' + id + ' board');
  };
  return { board, reject, record };
}

itWithModels(
  'rejects changed openings, poses and plausible but unmeasured roof bores before writing Blitzkrieg',
  async () => {
    const { board, reject, record } = await fixture('blitzkrieg-btz-3f');
    const [piece] = board.stockPieces!;
    reject({ stockPieces: undefined });
    reject({ stockPieces: [] });
    const [a, b] = piece.mouths!;
    const shifted = {
      ...a,
      origin: [a.origin[0] + 0.1, a.origin[1], a.origin[2]] as const,
    };
    for (const change of [
      { surfaceHash: 'd'.repeat(64) },
      { openings: 3 },
      { openings: 0 },
      { openings: 0, closedPod: true as const, mouths: undefined },
      { mouths: undefined },
      { mouths: [a] },
      { mouths: [a, a] },
      { mouths: [shifted, b] },
      { mouths: [{ ...a, radius: a.radius * 1.1 }, b] },
      { mouths: [{ ...a, direction: [0, 1, 0] as const }, b] },
      { mouths: [{ ...a, direction: [0, -1, 0] as const }, b] },
      { casingCuts: [{ point: a.origin, normal: a.direction }] },
    ])
      reject({ stockPieces: [{ ...piece, ...change }] });
    const seat = board.table.hardpoints.find(
      (s) => s.id === piece.hardpointId,
    )!;
    const { anchor } = seat;
    const claims = record.alignment.filter(
      (a) => a.level === 'board' && a.instanceId === piece.instanceId,
    );
    expect(claims).toHaveLength(1);
    const [pose] = claims;
    for (const key of [
      'yaw',
      'pitch',
      'roll',
      'width',
      'height',
      'depth',
    ] as const) {
      const alignment = record.alignment.map((a) =>
        a === pose ? { ...a, [key]: pose[key]! + 0.25 } : a,
      );
      reject({}, { ...record, alignment });
    }
    reject({}, { ...record, alignment: [...record.alignment, pose] });
    const variants = record.variants.map((v) =>
      v.stockId === record.stockId
        ? {
            ...v,
            weapons: v.weapons.map((w) =>
              w.instanceId === piece.instanceId
                ? { ...w, style: 'laser.s2' as const }
                : w,
            ),
          }
        : v,
    );
    reject({}, { ...record, variants });
    reject({
      table: {
        ...board.table,
        hardpoints: board.table.hardpoints.map((s) =>
          s === seat ? { ...seat, anchor: { ...anchor, seatId: 'other' } } : s,
        ),
      },
    });
    const moved = {
      ...seat,
      anchor: {
        ...anchor,
        rest: { ...anchor.rest, origin: IDENTITY_FRAME.origin },
      },
    };
    reject({
      table: {
        ...board.table,
        hardpoints: board.table.hardpoints.map((s) => (s === seat ? moved : s)),
      },
    });
    reject({
      table: { ...board.table, hardpoints: [...board.table.hardpoints, seat] },
    });
    reject({
      stockPlacements: [...board.stockPlacements, ...board.stockPlacements],
    });
    reject({ removals: [] });
    for (const malformed of [
      { removals: null },
      { removals: [null] },
      { stockPlacements: [null] },
      { removals: [{ ...board.removals[0], stockPiece: 'unidentified' }] },
    ]) {
      reject(malformed as unknown as Partial<Level>);
    }
    reject({
      removals: board.removals.map((r) => ({
        ...r,
        removedTriangles: r.removedTriangles + 1,
      })),
    });
    reject({
      removals: board.removals.map((r) => ({
        ...r,
        axis: { ...r.axis!, frame: IDENTITY_FRAME },
      })),
    });
  },
  60000,
);

itWithModels(
  'binds every Jaguar casing plane to the selected shells while retaining distinct adjacent guns',
  async () => {
    const { board, reject } = await fixture('jaguar-unknown');
    const [a, b, ...others] = board.stockPieces!;
    expect(others).toHaveLength(4);
    reject({ stockPieces: [a, ...others] });
    const [cut] = a.casingCuts!;
    for (const casingCuts of [
      undefined,
      [],
      [{ ...cut, normal: [0, 0, 0] as const }],
      [{ ...cut, point: [0, 1, 1] as const }],
    ]) {
      reject({ stockPieces: [{ ...a, casingCuts }, b, ...others] });
    }
    reject({
      stockPieces: [{ ...a, surfaceHash: b.surfaceHash }, b, ...others],
    });
    const instead = board.removals.find((r) => r.stockPiece)!;
    reject({
      removals: board.removals.map((r) =>
        r.stockPiece && r !== instead
          ? { ...r, stockPiece: instead.stockPiece }
          : r,
      ),
    });
  },
  90000,
);

itWithModels(
  'requires the simplified Gauss sleeve to corroborate the same aim on Hatamoto-Suna',
  async () => {
    const { board, reject } = await fixture('hatamoto-suna-htm-30s');
    const [piece] = board.stockPieces!;
    expect(piece.openings).toBe(1);
    expect(piece.mouths).toBeUndefined();
    expect(piece.casingCuts).toBeUndefined();
    // Repeating the same unmeasured data on a placement cannot establish
    // provenance for an otherwise legitimate sleeve.
    for (const extra of [
      { mouths: [bore] },
      { casingCuts: [{ point: bore.origin, normal: bore.direction }] },
    ])
      reject({
        stockPieces: [{ ...piece, ...extra }],
        stockPlacements: board.stockPlacements.map((p) =>
          p.instanceId === piece.instanceId ? { ...p, ...extra } : p,
        ),
      });
    reject({
      removals: board.removals.map((r) =>
        r.stockPiece
          ? { ...r, axis: { ...r.axis!, width: r.axis!.width / 2 } }
          : r,
      ),
    });
  },
  90000,
);

itWithModels(
  'requires a closed Shugenja pod and its original shin disc on both levels before allowing zero openings',
  async () => {
    const { board, reject, record } = await fixture('shugenja-sja-7d');
    expect(board.stockPieces).toHaveLength(1);
    const [piece] = board.stockPieces!;
    expect(piece).toMatchObject({ closedPod: true, openings: 0 });
    reject({ stockPieces: undefined });
    reject({ stockPieces: [] });
    reject({}, record, { stockPieces: undefined });
    for (const change of [
      { closedPod: undefined },
      { openings: 1 },
      { openings: 1, closedPod: undefined },
      { mouths: [] },
      { mouths: [bore] },
      { casingCuts: [] },
    ])
      reject({ stockPieces: [{ ...piece, ...change }] });
    for (const closedPod of [
      undefined,
      null,
      {},
      false,
      [0, 0, 0],
      [0, 1, 0],
      [0, 1, NaN],
    ]) {
      const removals = board.removals.map((r) =>
        r.stockPiece ? { ...r, stockPiece: { ...r.stockPiece, closedPod } } : r,
      );
      reject({ removals } as unknown as Partial<Level>);
    }
    // Even with the correct shell and surface hash, the witness must be
    // the actual other print's measured disc, including its full width.
    reject({}, record, {
      removals: record.levels.studio.removals.map((r) =>
        r.stockPiece ? { ...r, width: r.width * 1.01 } : r,
      ),
    });
  },
  120000,
);
