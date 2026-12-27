import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import { matchesBarrel } from '../gallery/barrels';
import { pairPrint } from '../gallery/pairedPrint';
import { rosterStatus } from '../gallery/rosters';
import { frontFace } from '../gallery/stripCandidates';
import { stripMesh } from '../gallery/stripMesh';
import { measureBothLevels, readStockPrint } from './galleryPrint.test-support';
import { expectListedBuild } from './listedBuild.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);
async function vulture() {
  const { job, print: pick } = await readStockPrint('vulture-prime');
  return { job, pick };
}
itWithModels(
  'removes the four parallel arm barrels on Vulture without replacing the torso evidence',
  async () => {
    const { job, pick } = await vulture();
    expect(pick.score).toMatchObject({
      identified: false,
      requested: 6,
      paired: 4,
    });
    const { studio: high, board: low } = await measureBothLevels(
      job.body,
      pick,
    );
    for (const [source, fit] of [
      [pick.studio, high],
      [pick.board, low],
    ] as const) {
      const { record } = fit;
      await expectListedBuild(
        record.table.chassisId,
        job.body.tonnage,
        pick.stock.map((row) => row.id),
        fit,
      );
      expect(record.sectionIssues).toEqual([]);
      expect(record.probeIssues).toEqual([]);
      expect(record.customIssues).toEqual([]);
      expect(record.registrationIssues).toHaveLength(2);
      expect(
        record.registrationIssues.every((issue) => issue.includes('Torso')),
      ).toBe(true);
      const before = stripMesh(source.original, G.Upper),
        after = stripMesh(source.strip.surfaces, G.Upper);
      for (const arm of [L.LEFT_ARM, L.RIGHT_ARM]) {
        const pair = source.paired.filter((p) => p.location === arm);
        expect(pair).toHaveLength(2);
        const [long, short] = pair;
        expect(long.stockSocketOrder).toBe(1);
        expect(long.axis!.reach).toBeGreaterThan(short.axis!.reach + 2);
        expect(Math.abs(long.center[0])).toBeLessThan(
          Math.abs(short.center[0]),
        );
        for (const root of pair) {
          const [x, y, z] = root.center;
          expect(frontFace(before, undefined, x, z, 1).depth).toBeGreaterThan(
            y + 9,
          );
          expect(frontFace(after, undefined, x, z, 1).depth).toBeCloseTo(y, 3);
          const seats = record.table.hardpoints.filter(
            (s) => s.location === arm && matchesBarrel(s, root.axis!),
          );
          expect(seats).toHaveLength(1);
          const placements = record.stockPlacements.filter(
            (p) => p.hardpointId === seats[0].id,
          );
          expect(placements.map((p) => p.style)).toEqual([
            root === long ? 'pulse.s3' : 'pulse.s2',
          ]);
        }
      }
    }
  },
  120000,
);

itWithModels(
  'keeps all four originals if the short right bore disappears on the board model',
  async () => {
    const { pick } = await vulture();
    const roster = pick.stock.find((row) => row.id === pick.stockId)!.roster;
    const status = rosterStatus(roster, false);
    const board = pick.board.original.map((s) => {
      if (s.group !== G.Upper) return s;
      const positions = s.positions.slice();
      for (let i = 0; i < positions.length; i += 3) {
        if (
          positions[i] > 15 &&
          positions[i + 1] > 12.9 &&
          positions[i + 2] < 32
        )
          positions[i + 1] = 12.9;
      }
      return { ...s, positions };
    });
    const result = pairPrint({
      studio: pick.studio.original,
      board,
      geometry: pick.geometry,
      identified: false,
      roster,
      status,
      variants: [status.weapons],
    });
    for (const { strip, paired } of [result.studio, result.board]) {
      expect(paired.map((p) => p.openings)).toEqual([28, 28]);
      expect(strip.warnings).toContain('strip-unresolved:Right Arm:front:0/2');
      expect(strip.warnings).toContain('strip-unresolved:Left Arm:front:0/2');
    }
  },
  90000,
);
