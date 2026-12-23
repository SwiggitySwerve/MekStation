/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { applyFrame } from '@/components/gameplay/miniatureHierarchy/frames';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import { pairedArmClusters } from '../gallery/armClusters';
import { armBacking } from '../gallery/armShaft';
import { prepareBody } from '../gallery/prepare';
import { seatContact } from '../gallery/seats';
import {
  exactGalleryPrint,
  galleryPrintFixture,
} from './galleryPrint.test-support';
import { expectListedGaps, listedVariants } from './listedGaps.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

const ref = 'bruin-unknown';
const model = 'bruin-standard';
const read = galleryPrintFixture(ref, undefined, model);

itWithModels(
  'keeps the Bruin Gauss shroud and both short lasers on the printed lines of fire',
  async () => {
    const { job, recipes, directory } = exactGalleryPrint(ref, model);
    const { record, row } = await prepareBody(job, recipes, directory, false);
    await expectListedGaps(record);
    expect(row.variants).toBe(2);
    expect(row.clear).toBe(2 - listedVariants(record).length);
    expect(record.review).toEqual([]);
    expect(record.checks).toMatchObject({
      requested: 7,
      paired: 7,
      removals: true,
      sections: true,
      registration: true,
      custom: true,
    });
    const print = await read();
    for (const level of ['studio', 'board'] as const) {
      const { table, stockPlacements } = record.levels[level];
      for (const [id, style, aim, studio, board] of [
        [
          'ra-front',
          'gauss.s2',
          -0.08941,
          [[20.969, 27.966, 30.431], 1.959, 1.446, 9.423],
          [[21.02, 28.034, 30.379], 1.964, 1.449, 9.446],
        ],
        [
          'ra-front-2',
          'laser.er.s2',
          -0.08583,
          [[22.293, 13.208, 26.381], 1.469, 1.469, 1.359],
          [[22.347, 13.241, 26.319], 1.473, 1.473, 1.59],
        ],
        [
          'la-front-2',
          'laser.er.s2',
          0.07899,
          [[-22.49, 15.283, 27.151], 1.495, 1.495, 1.359],
          [[-22.545, 15.32, 27.091], 1.499, 1.499, 1.59],
        ],
      ] as const) {
        const [tip, width, height, reach] = level === 'studio' ? studio : board;
        const seat = table.hardpoints.find((s) => s.id === id)!;
        expect(seat.section).toBe(
          id.startsWith('la') ? S.LEFT_FOREARM : S.RIGHT_FOREARM,
        );
        expect(
          stockPlacements
            .filter((p) => p.hardpointId === id)
            .map((p) => p.style),
        ).toEqual([style]);
        const rest = seat.anchor.rest;
        expect(rest.forward[0]).toBeCloseTo(aim, 4);
        const fit = seat.barrelFit!;
        expect(fit.estimated).toBeUndefined();
        expect(fit.width * rest.scale).toBeCloseTo(width, 3);
        expect(fit.height * rest.scale).toBeCloseTo(height, 3);
        const end = applyFrame(rest, [0, fit.front, 0]);
        end.forEach((v, i) => expect(v).toBeCloseTo(tip[i], 3));
        seatContact(seat).forEach((v, i) =>
          expect(v).toBeCloseTo(end[i] - rest.forward[i] * reach, 2),
        );
        const axis = print[level].paired.find(
          (r) => r.axis && Math.abs(r.axis.frame.origin[1] - end[1]) < 0.01,
        )?.axis;
        expect(axis).toBeDefined();
        expect(armBacking(print[level].strip.surfaces, axis!)).toBeCloseTo(
          axis!.reach,
          4,
        );
        expect(
          record.alignment.find((r) => r.level === level && r.seat === id),
        ).toMatchObject({ source: 'Measured barrel' });
      }
    }
  },
  90000,
);

itWithModels(
  'withholds the converging fits when a board rim, backing, or stock arm disagrees',
  async () => {
    const { stockId, stock, studio, board, geometry } = await read();
    const { roster, status } = stock.find((s) => s.id === stockId)!;
    const input = {
      roster,
      status,
      geometry,
      studio: studio.original,
      board: board.original,
      identified: true,
    };
    const base = { high: studio.strip, low: board.strip };
    const fit = pairedArmClusters(base, input);
    expect(fit?.boardAxes?.size).toBe(3);
    expect(fit?.high).toBe(base.high);
    expect(fit?.low).toBe(base.low);
    // Move an interior vertex on the reduced lip or the nested Gauss liner.
    // The overall extrema, counts and paired collar records are unchanged.
    for (const [x, y, z] of [
      [-22.177, 15.064, 27.33],
      [21.527, 24.581, 29.682],
    ]) {
      const damaged = board.original.map((surface) => {
        if (surface.group !== G.Upper) return surface;
        const positions = surface.positions.slice();
        for (let i = 0; i < positions.length; i += 3) {
          if (
            Math.hypot(
              positions[i] - x,
              positions[i + 1] - y,
              positions[i + 2] - z,
            ) < 0.001
          )
            positions[i + 1] -= 0.08;
        }
        return { ...surface, positions };
      });
      expect(
        pairedArmClusters(base, { ...input, board: damaged }),
      ).toBeUndefined();
    }
    const displaced = board.strip.surfaces.map((s) => ({
      ...s,
      positions: s.positions.map((n, i) =>
        i % 3 === 1 && s.positions[i - 1] > 19 && n > 15 ? n - 0.55 : n,
      ),
    }));
    expect(
      pairedArmClusters(
        { ...base, low: { ...base.low, surfaces: displaced } },
        input,
      ),
    ).toBeUndefined();
    const weapons = status.weapons.map((w) =>
      w.location === L.RIGHT_ARM ? { ...w, isRearMounted: true } : w,
    );
    expect(
      pairedArmClusters(base, { ...input, status: { ...status, weapons } }),
    ).toBeUndefined();
    const removals = base.low.removals.map((r) =>
      r.location === L.RIGHT_ARM && r.axis && r.axis.reach > 8
        ? {
            ...r,
            axis: {
              ...r.axis,
              frame: { ...r.axis.frame, forward: [0, 1, 0] as const },
            },
          }
        : r,
    );
    expect(
      pairedArmClusters({ ...base, low: { ...base.low, removals } }, input),
    ).toBeUndefined();
  },
  60000,
);
