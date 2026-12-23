/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { applyFrame } from '@/components/gameplay/miniatureHierarchy/frames';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import { pairedArmClusters } from '../gallery/armClusters';
import { readGalleryJobs } from '../gallery/inputs';
import { prepareBody } from '../gallery/prepare';
import { readGalleryRoster, rosterStatus } from '../gallery/rosters';
import { seatContact } from '../gallery/seats';
import { selectGalleryPrint } from '../gallery/selection';
import { stripGalleryWeapons } from '../gallery/strip';
import { expectListedGaps, listedVariants } from './listedGaps.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

const ref = 'vanquisher-vqr-2a',
  id = 'vanquisher-vqr-7u';

itWithModels(
  'requires the original backs and matching aim of both Vanquisher arms',
  async () => {
    const {
      jobs: [job],
      recipes,
      directory,
    } = readGalleryJobs([ref]);
    const rosters = new Map();
    for (const key of job.body.variantIds)
      rosters.set(key, await readGalleryRoster(key, C.BIPED));
    const print = selectGalleryPrint(job, recipes, rosters, directory);
    expect(print.asset.id).toBe(id);
    const { geometry } = print,
      roster = rosters.get(id)!;
    const studio = print.studio.original,
      board = print.board.original;
    const details = {
      studio,
      board,
      geometry,
      roster,
      identified: true,
      status: rosterStatus(roster, false),
    };
    const strips = {
      high: stripGalleryWeapons(studio, geometry, roster.loadout),
      low: stripGalleryWeapons(board, geometry, roster.loadout),
    };
    const result = pairedArmClusters(strips, details);
    expect(result?.boardAxes?.size).toBe(4);
    expect(result?.high.surfaces).toBe(strips.high.surfaces);
    expect(result?.low.surfaces).toBe(strips.low.surfaces);
    const moved = board.map((surface) => {
      if (surface.group !== G.Upper) return surface;
      const positions = surface.positions.slice();
      for (let i = 0; i < positions.length; i += 3) {
        if (positions[i] > 19 && positions[i + 1] > 10) positions[i] += 0.55;
      }
      return { ...surface, positions };
    });
    expect(
      pairedArmClusters(strips, { ...details, board: moved }),
    ).toBeUndefined();
  },
  90000,
);

itWithModels(
  'tracks all four real Vanquisher openings while retaining the unconfirmed head and second torso weapon',
  async () => {
    const {
      jobs: [job],
      recipes,
      directory,
    } = readGalleryJobs([ref]);
    const { record, row } = await prepareBody(job, recipes, directory, false);
    await expectListedGaps(record);
    expect(row.clear).toBe(
      record.variants.length - listedVariants(record).length,
    );
    expect(record.approved).toBe(false);
    expect(record.review).toContain('strip-paired:6/8');
    expect(record.checks).toMatchObject({
      paired: 6,
      requested: 8,
      geometry: false,
      registration: true,
      sections: true,
      custom: true,
    });
    for (const [level, data] of Object.entries(record.levels)) {
      expect(data.warnings).toEqual(
        expect.arrayContaining([
          'strip-unresolved:Head:front:0/1',
          'strip-unresolved:Left Torso:front:1/2',
        ]),
      );
      const board = level === 'board';
      const metric = board ? 1.004588 : 1;
      for (const [seatId, tip, forward, width, reach, boardReach] of [
        ['la-front', [-18.914, 14.613, 35.745], -0.0152, 1.657, 6.187, 6.216],
        ['ra-front', [20.74, 14.128, 35.745], 0.1034, 1.665, 6.188, 6.217],
        ['la-front-2', [-18.369, 4.047, 31.054], -0.0151, 1.514, 6.851, 7.017],
        ['ra-front-2', [19.275, 3.648, 31.054], 0.1019, 1.514, 6.851, 7.017],
      ] as const) {
        const seat = data.table.hardpoints.find((s) => s.id === seatId)!;
        const fit = seat.barrelFit;
        expect(fit).toBeDefined();
        expect(fit!.estimated).toBeUndefined();
        expect(seat.section).toBe(
          seat.id.startsWith('la') ? S.LEFT_UPPER_ARM : S.RIGHT_UPPER_ARM,
        );
        const placed = data.stockPlacements.filter(
          (p) => p.hardpointId === seat.id,
        );
        expect(placed.map((p) => p.style)).toEqual([
          seat.id.endsWith('-2') ? 'flamer.er.s1' : 'ppc.plasma.s2',
        ]);
        const { rest } = seat.anchor;
        expect(rest.forward[0]).toBeCloseTo(forward, 3);
        expect(rest.forward[2]).toBeCloseTo(-0.0859, 3);
        expect(fit!.width * rest.scale).toBeCloseTo(width * metric, 2);
        const end = applyFrame(rest, [0, fit!.front, 0]);
        end.forEach((v, i) => expect(v).toBeCloseTo(tip[i] * metric, 2));
        const contact = seatContact(seat);
        contact.forEach((v, i) =>
          expect(v).toBeCloseTo(
            end[i] - rest.forward[i] * (board ? boardReach : reach),
            2,
          ),
        );
      }
    }
  },
  90000,
);
