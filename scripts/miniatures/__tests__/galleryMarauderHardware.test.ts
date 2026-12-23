/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { seatHardware } from '@/components/gameplay/miniatureAssets/seatHardware';
import {
  groupBounds,
  surfaceDigest,
} from '@/components/gameplay/miniatureAssets/surfaces';
import {
  LEVELS,
  MountLevel,
} from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import { applyFrame } from '@/components/gameplay/miniatureHierarchy/frames';
import { HEEL_INSET } from '@/components/gameplay/miniatureHierarchy/hardpoints';
import {
  SectionId as S,
  sectionSubtree,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import type { IStockAdjustmentInput } from '../gallery/stockAdjustment';

import { readGalleryJobs } from '../gallery/inputs';
import {
  MARAUDER_STOCK_IDS,
  marauderHardware,
} from '../gallery/marauderHardware';
import { prepareBody } from '../gallery/prepare';
import { readGalleryRoster } from '../gallery/rosters';
import { seatContact } from '../gallery/seats';
import { selectGalleryPrint } from '../gallery/selection';
import { crosses, meshTree } from '../mounts/checks';

/** The mech's tonnage sets every gun's size. */
const TONNAGE = 75;
const SIZING = { tonnage: TONNAGE };

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

const donor = 'marauder-mad-3r';
const targets = ['marauder-mad-9m', 'marauder-mad-9m2'];
const streak = ['streak.srm.s1.r6'] as const;

async function read() {
  const {
    jobs: [job],
    recipes,
    directory,
  } = readGalleryJobs([], [donor, ...targets]);
  const { record } = await prepareBody(job, recipes, directory, false);
  const rosters = new Map(
    await Promise.all(
      job.body.variantIds.map(
        async (id) =>
          [id, await readGalleryRoster(id, record.configuration)] as const,
      ),
    ),
  );
  return {
    record,
    print: selectGalleryPrint(job, recipes, rosters, directory),
  };
}
let source: ReturnType<typeof read> | undefined;
async function trial(stockId: string, level: MountLevel) {
  const { record, print } = await (source ??= read());
  const { table } = record.levels[level];
  const request: IStockAdjustmentInput = {
    tonnage: TONNAGE,
    referenceId: record.referenceId,
    modelId: record.modelId,
    donorId: record.stockId,
    stockId,
    table,
    level,
    levels: record.levels,
    weapons: record.variants.find((v) => v.stockId === stockId)!.weapons,
  };
  const left = table.hardpoints.find((s) => s.id === 'lt-front')!;
  const right = table.hardpoints.find((s) => s.id === 'rt-front')!;
  return { request, left, right, body: print[level].strip.surfaces };
}

function spans(mesh: readonly IMiniatureSurface[]) {
  const { lo, hi } = groupBounds(mesh, G.Upper);
  return hi.map((v, i) => v - lo[i]);
}

// A few triangles piercing the plate can hide a floating heel corner.
// Isolate the back face and check its entire perimeter against the real armor.
function rearFace(mesh: readonly IMiniatureSurface[]) {
  const y = groupBounds(mesh, G.Upper).lo[1];
  return mesh.flatMap(({ positions, indices }) => {
    const back: number[] = [];
    for (let i = 0; i < indices.length; i += 3) {
      const face = indices.subarray(i, i + 3);
      if (face.every((k) => Math.abs(positions[3 * k + 1] - y) < 1e-5))
        back.push(...face);
    }
    return back.length ? [{ positions, indices: back }] : [];
  });
}

for (const level of LEVELS) {
  itWithModels(
    'seats both Streak racks at one table size on the Marauder torso on ' +
      level,
    async () => {
      expect(MARAUDER_STOCK_IDS).toEqual(targets);
      const {
        request: { table },
        body,
      } = await trial(targets[0], level);
      const remaining = (section: S) =>
        meshTree(
          segmentBodySurfaces(
            body,
            sectionSubtree(section, table.configuration),
            table.sectionCuts!,
          ).surfaces,
        );
      const armLost = remaining(S.LEFT_UPPER_ARM);
      const torsoLost = remaining(S.LEFT_TORSO);
      for (const id of targets) {
        const { request, left, right } = await trial(id, level);
        const resolve = marauderHardware(request) ?? seatHardware;
        const original = seatHardware(left, streak, level, SIZING);
        const fit = resolve(left, streak, level, SIZING);
        const ref = seatHardware(right, streak, level, SIZING);
        const rack = fit.weapons[0];
        const expected = spans(ref.weapons[0]);
        spans(rack).forEach((v, i) => expect(v).toBeCloseTo(expected[i], 4));
        // The hand fit moves the rack; the table, not the seat's scale, sizes it.
        expect(spans(rack)[0]).toBeCloseTo(spans(original.weapons[0])[0], 4);
        expect(fit.slotFrames).toHaveLength(1);
        const [frame] = fit.slotFrames!;
        const [x, y, z] = seatContact(left);
        expect(frame.forward).toEqual(left.anchor.rest.forward);
        expect(frame.up).toEqual(left.anchor.rest.up);
        expect(applyFrame(frame, [0, HEEL_INSET, 0])).toEqual([
          x - 0.095,
          y,
          z - 0.25,
        ]);
        expect(fit.supports).toEqual(original.supports);
        expect(crosses(meshTree(rack), armLost)).toBe(true);
        // Known contact at the table size: the rack reaches the remaining
        // torso, by less than 0.25. On the board mesh every place that clears
        // the torso shows the rack's rear face, so it stays here.
        expect(crosses(meshTree(rack), torsoLost)).toBe(true);
        const outward = rack.map((s) => ({
          ...s,
          positions: s.positions.map((v, i) => (i % 3 ? v : v - 0.25)),
        }));
        expect(crosses(meshTree(outward), torsoLost)).toBe(false);
        const rear = rearFace(rack);
        expect(rear.length).toBeGreaterThan(0);
        expect(crosses(meshTree(rear), armLost)).toBe(false);
        const other =
          level === MountLevel.Board ? MountLevel.Studio : MountLevel.Board;
        for (const [seat, styles, detail] of [
          [right, streak, level],
          [{ ...left }, streak, level],
          [left, streak, other],
          [left, [], level],
          [left, ['laser.s2'], level],
        ] as const) {
          const actual = resolve(seat, styles, detail, SIZING);
          const unchanged = seatHardware(seat, styles, detail, SIZING);
          expect(actual.slotFrames).toEqual(unchanged.slotFrames);
          expect(
            surfaceDigest([...actual.supports, ...actual.weapons.flat()]),
          ).toBe(
            surfaceDigest([...unchanged.supports, ...unchanged.weapons.flat()]),
          );
        }
        // Two full-size racks never share a point.
        expect(() =>
          resolve(left, [...streak, ...streak], level, SIZING),
        ).toThrow(/One gun per connection point/);
      }
    },
    180_000,
  );

  itWithModels(
    'rejects stale Marauder plates and nonstock rosters on ' + level,
    async () => {
      for (const id of targets) {
        const { request, left, right } = await trial(id, level);
        const { weapons, table } = request;
        expect(
          marauderHardware({ ...request, weapons: [...weapons].reverse() }),
        ).toBeDefined();
        const [first, ...rest] = weapons;
        for (const change of [
          { style: 'laser.s2' as const },
          { location: L.CENTER_TORSO },
          { isRearMounted: true },
          { instanceId: rest[0].instanceId },
        ])
          expect(
            marauderHardware({
              ...request,
              weapons: [{ ...first, ...change }, ...rest],
            }),
          ).toBeUndefined();
        for (const key of ['referenceId', 'donorId', 'stockId', 'modelId'])
          expect(
            marauderHardware({ ...request, [key]: 'other' }),
          ).toBeUndefined();
        expect(
          marauderHardware({
            ...request,
            stockId: targets.find((k) => k !== id)!,
          }),
        ).toBeUndefined();
        expect(marauderHardware({ ...request, weapons: rest })).toBeUndefined();
        const changed = (patch: Partial<typeof table>) =>
          marauderHardware({
            ...request,
            levels: undefined,
            table: { ...table, ...patch },
          });
        expect(changed({ chassisId: 'another' })).toBeUndefined();
        expect(changed({ rigid: true })).toBeUndefined();
        expect(changed({ sectionCuts: [] })).toBeUndefined();
        const cuts = table.sectionCuts!;
        const wall = cuts.find((c) => c.section === S.LEFT_TORSO)!;
        const { lo, hi } = wall.bounds!;
        for (const patch of [
          {
            plane: {
              ...wall.plane,
              point: [wall.plane.point[0] - 0.02, 0, 0] as const,
            },
          },
          {
            bounds: {
              lo,
              hi: [hi[0], hi[1], left.anchor.rest.origin[2]] as const,
            },
          },
        ])
          expect(
            changed({
              sectionCuts: cuts.map((c) =>
                c === wall ? { ...c, ...patch } : c,
              ),
            }),
          ).toBeUndefined();
        for (const seat of [left, right]) {
          const { rest } = seat.anchor;
          const plug = (change: Partial<typeof seat>) =>
            changed({
              hardpoints: table.hardpoints.map((s) =>
                s === seat ? { ...seat, ...change } : s,
              ),
            });
          expect(
            changed({ hardpoints: [...table.hardpoints, seat] }),
          ).toBeUndefined();
          expect(plug({ section: S.CENTER_TORSO })).toBeUndefined();
          expect(plug({ customOnly: false })).toBeUndefined();
          expect(plug({ launcherGrade: 0 })).toBeUndefined();
          expect(
            plug({ barrelFit: { ...right.barrelFit!, estimated: true } }),
          ).toBeUndefined();
          for (const change of [
            { scale: rest.scale * 1.01 },
            {
              origin: [
                rest.origin[0] + 0.01,
                rest.origin[1],
                rest.origin[2],
              ] as const,
            },
            { up: [1, 0, 0] as const },
          ])
            expect(
              plug({
                anchor: { ...seat.anchor, rest: { ...rest, ...change } },
              }),
            ).toBeUndefined();
        }
      }
    },
    180_000,
  );
}
