/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { assembleCustomMount } from '@/components/gameplay/miniatureAssets/assembleCustomMount';
import { surfaceDigest } from '@/components/gameplay/miniatureAssets/surfaces';
import {
  FACE_RIM,
  isLauncherStyle,
  launcherOpenings,
  podFaceGrid,
} from '@/components/gameplay/miniatureAssets/weapons/layout';
import { launcherRegion } from '@/components/gameplay/miniatureAssets/weapons/podCellGeometry';
import {
  cellGrid,
  MIN_PITCH,
} from '@/components/gameplay/miniatureAssets/weapons/rackCells';
import { gunFactors } from '@/components/gameplay/miniatureAssets/weaponSize';
import { applyFrame } from '@/components/gameplay/miniatureHierarchy/frames';
import {
  sectionSubtree,
  SectionId as S,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import { readGalleryJobs } from '../gallery/inputs';
import { fitOffsetLauncher } from '../gallery/offsetLauncher';
import { prepareBody } from '../gallery/prepare';
import { measuredSeat } from '../gallery/registration';
import { verifyGalleryResult } from '../gallery/results';
import { readGalleryRoster, type IGalleryRoster } from '../gallery/rosters';
import { selectGalleryPrint } from '../gallery/selection';
import { frontFace } from '../gallery/stripCandidates';
import { stripMesh } from '../gallery/stripMesh';
import { StockGapKind } from '../weaponSizeCheck';
import { listedGaps } from './listedGaps.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

const ids = [
  '10m',
  '10s',
  '10se',
  '11s',
  '17s',
  '5s',
  '5se',
  '5ss',
  '5sb',
  '7s',
  '8m',
  '9m',
  '9s',
  '9se',
  '9t',
].map((v) => 'thunderbolt-tdr-' + v);

async function read() {
  const {
    jobs: [job],
    recipes,
    directory,
  } = readGalleryJobs([], ids);
  const rosters = new Map<string, IGalleryRoster>();
  for (const id of ids) rosters.set(id, await readGalleryRoster(id, C.BIPED));
  const print = selectGalleryPrint(job, recipes, rosters, directory);
  const trial = await prepareBody(job, recipes, directory, false);
  verifyGalleryResult(job, trial, false);
  // The mech's tonnage sets every gun's size.
  return { print, record: trial.record, tonnage: job.body.tonnage };
}

let cached: ReturnType<typeof read> | undefined;
const load = () => (cached ??= read());

for (const level of ['board', 'studio'] as const) {
  itWithModels(
    'gives each Thunderbolt left launcher its own rolled panel above the three laser muzzles on ' +
      level,
    async () => {
      const { print, record, tonnage } = await load();
      expect(record.approved).toBe(false);
      expect(record.review).toEqual(['strip-unlabeled:thunderbolt-primitive']);
      expect(record.checks).toMatchObject({
        sections: true,
        custom: true,
        registration: true,
        paired: 8,
      });
      const { table } = record.levels[level];
      const bodySurfaces = print[level].strip.surfaces;
      const input = {
        tonnage,
        level,
        assetId: record.modelId,
        bodySurfaces,
        table,
      };
      const counts: number[] = [];
      for (const {
        id,
        roster: { loadout },
        status,
      } of print.stock) {
        const mounted = assembleCustomMount({ ...input, loadout });
        const leftOff: readonly string[] = mounted.leftOff;
        expect(mounted.placements.map((p) => p.instanceId)).toEqual(
          status.weapons
            .map((w) => w.instanceId)
            .filter((w) => !leftOff.includes(w)),
        );
        // Only the listed guns lack a point.
        expect(
          status.weapons
            .filter((w) => leftOff.includes(w.instanceId))
            .map((w) => w.location)
            .sort(),
        ).toEqual(
          listedGaps(record)
            .filter((g) => g.variant === id && g.kind === StockGapKind.Missing)
            .map((g) => g.location)
            .sort(),
        );
        expect(leftOff).toHaveLength(
          status.weapons.filter((w) => leftOff.includes(w.instanceId)).length,
        );
        const guns = mounted.placements.filter(
          (p) => p.section === S.LEFT_TORSO,
        );
        const rack = guns.find((p) => isLauncherStyle(p.style));
        if (!rack) continue;
        expect(new Set(guns.map((p) => p.hardpointId)).size).toBe(4);
        const count = launcherOpenings(rack.style);
        const seat = table.hardpoints.find((h) => h.id === rack.hardpointId)!;
        expect(seat.emptyCover?.retainDoor).toBe(true);
        const { scale, forward, up } = seat.anchor.rest;
        expect(forward).toEqual([0, 1, 0]);
        expect((Math.atan2(up[0], up[2]) * 180) / Math.PI).toBeCloseTo(8, 1);
        expect(seat.podFace!.width * scale).toBeGreaterThan(4.7);
        expect(seat.podFace!.height * scale).toBeGreaterThan(3.1);
        // Probe each mouth through the complete loaded mesh. A recessed
        // bore has a visible rim and a floor behind it on the same axis.
        if (!counts.includes(count)) {
          const mesh = stripMesh(mounted.surfaces, seat.group);
          const { width, height, front } = seat.podFace!;
          const { columns } = podFaceGrid(
            rack.style,
            launcherRegion(seat.location),
            width,
            height,
          );
          // The tubes have the table size; the face's own grid places them.
          const mouth = gunFactors(rack.style, { tonnage }).mouth! / scale;
          const rows = Math.ceil(count / columns);
          const grid = cellGrid({
            n: count,
            cols: columns,
            width: Math.max(
              width - 2 * FACE_RIM,
              (columns * mouth) / MIN_PITCH,
            ),
            height: Math.max(height - 2 * FACE_RIM, (rows * mouth) / MIN_PITCH),
          });
          const radius = grid.step / 2;
          for (let tube = 0; tube < count; tube++) {
            const { x, z } = grid.at(tube);
            const depth = (dx: number) => {
              const [a, b, c] = applyFrame(seat.anchor.rest, [
                x + dx,
                front,
                z,
              ]);
              return (
                (b - frontFace(mesh, undefined, a, c, 1).depth) /
                (scale * radius)
              );
            };
            expect(depth(0)).toBeGreaterThan(0.5);
            expect(depth(0)).toBeLessThan(0.9);
            expect(depth(0.92 * radius)).toBeCloseTo(0, 2);
            expect(depth(0.45 * mouth)).toBeGreaterThan(0);
            expect(depth(0.51 * mouth)).toBeCloseTo(0, 2);
          }
        }
        counts.push(count);
        const single = loadout.filter((m) => m.instanceId === rack.instanceId);
        expect(
          assembleCustomMount({ ...input, loadout: single }).placements,
        ).toEqual([rack]);
        const lasers = loadout.filter((m) => m.instanceId !== rack.instanceId);
        const noRack = assembleCustomMount({ ...input, loadout: lasers });
        expect(noRack.placements).toEqual(
          mounted.placements.filter((p) => p !== rack),
        );
        expect(noRack.emptyCovers).not.toContain(seat.id);
        for (const section of [
          S.LEFT_TORSO,
          S.LEFT_UPPER_ARM,
          S.RIGHT_TORSO,
          S.HEAD,
        ]) {
          const omittedSections = sectionSubtree(section, C.BIPED);
          const loss = assembleCustomMount({
            ...input,
            loadout,
            omittedSections,
          });
          expect(loss.placements).toEqual(
            mounted.placements.filter(
              (p) => !omittedSections.includes(p.section),
            ),
          );
        }
      }
      expect(counts.sort((a, b) => a - b)).toEqual([6, 6, 6, 10, 10, 10, 15]);
      // The original 5S has just three left guns. An unused panel must
      // leave the same triangle stream as a carrier with only those bores.
      const original = print.stock.find((r) => r.id === record.stockId)!.roster;
      const without = {
        ...table,
        hardpoints: table.hardpoints.filter(
          (h) => !(h.location === L.LEFT_TORSO && h.podFace),
        ),
      };
      const stock = assembleCustomMount({
        ...input,
        loadout: original.loadout,
      });
      const control = assembleCustomMount({
        ...input,
        loadout: original.loadout,
        table: without,
      });
      expect(stock.placements).toEqual(control.placements);
      expect(surfaceDigest(stock.surfaces)).toEqual(
        surfaceDigest(control.surfaces),
      );
    },
    120000,
  );
}

itWithModels(
  'withholds the panel if the board armor lip has a different roll',
  async () => {
    const { print, record } = await load();
    const { table } = record.levels.board;
    // The launcher is measured on the printed collars before the points file.
    const seats = table.hardpoints
      .filter(
        (h) => !h.extraPoint && !(h.location === L.LEFT_TORSO && h.podFace),
      )
      .map(measuredSeat);
    const reference = record.levels.studio.table.hardpoints;
    const stock = print.stock.find((r) => r.id === record.stockId)!.roster
      .loadout;
    const loadouts = print.stock.map((r) => r.roster.loadout);
    const surfaces = print.board.strip.surfaces;
    const input = {
      surfaces,
      reference,
      stock,
      geometry: print.geometry,
      paired: print.board.paired,
      seats,
      cuts: table.sectionCuts!,
    };
    expect(fitOffsetLauncher(input, loadouts)).toHaveLength(seats.length + 1);
    expect(fitOffsetLauncher(input, [stock])).toBe(seats);
    const shifted = surfaces.map((s) => ({
      ...s,
      positions: s.positions.map((v, i) =>
        i % 3 === 0 &&
        v > -12 &&
        v < -11.4 &&
        s.positions[i + 1] > 7.4 &&
        s.positions[i + 2] > 40 &&
        s.positions[i + 2] < 40.5
          ? v + 0.3
          : v,
      ),
    }));
    expect(fitOffsetLauncher({ ...input, surfaces: shifted }, loadouts)).toBe(
      seats,
    );
  },
  120000,
);
