/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import {
  applyFrame,
  invertFrame,
} from '@/components/gameplay/miniatureHierarchy/frames';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import { readGalleryJobs } from '../gallery/inputs';
import { prepareBody } from '../gallery/prepare';
import {
  readGalleryRoster,
  rosterStatus,
  type IGalleryRoster,
} from '../gallery/rosters';
import { distance } from '../gallery/seats';
import { selectGalleryPrint } from '../gallery/selection';
import { stripGalleryWeapons } from '../gallery/strip';
import { pairedTwinPlates } from '../gallery/twinPlates';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

itWithModels(
  'trims both Whitworth chest racks without flattening their measured yaw, pitch or depth',
  async () => {
    const {
      jobs: [job],
      recipes,
      directory,
    } = readGalleryJobs(['whitworth-wth-1s']);
    const { record: r } = await prepareBody(job, recipes, directory, false);
    expect(r.modelId).toBe('whitworth-wth-1');
    expect(r.approved).toBe(false);
    for (const side of [L.LEFT_TORSO, L.RIGHT_TORSO]) {
      const high = r.levels.studio.removals.find((s) => s.location === side);
      expect(high?.face?.wells).toHaveLength(10);
      const face = high!.face!;
      expect(face.frame.forward[0]).toBeCloseTo(0.173, 2);
      expect(face.frame.forward[2]).toBeCloseTo(0.087, 2);
      for (const level of [r.levels.studio, r.levels.board]) {
        const bank = level.removals.filter((s) => s.location === side);
        expect(bank).toHaveLength(1);
        expect(bank[0]).toMatchObject({ kind: 'trim', openings: 10 });
        expect(bank[0].capTriangles).toBeGreaterThan(0);
        expect(bank[0].face?.wells).toHaveLength(10);
        expect(bank[0].reach).toBeGreaterThan(0.17);
        const seat = level.table.hardpoints.find(
          (s) => s.location === side && s.podFace,
        );
        expect(seat?.podFace?.profile?.wells).toHaveLength(10);
        expect(seat!.anchor.rest.forward).toEqual(face.frame.forward);
        expect(
          level.stockPlacements
            .filter((p) => p.hardpointId === seat!.id)
            .map((p) => p.style),
        ).toEqual(['missile.lrm.s2.r10']);
        const pod = seat!.podFace!;
        for (const [i, w] of pod.profile!.wells!.entries()) {
          const ref = face.wells![i];
          expect(
            distance(
              applyFrame(face.frame, [ref.x, 0, ref.z]),
              applyFrame(seat!.anchor.rest, [w.x, pod.front, w.z]),
            ),
          ).toBeLessThan(1e-5);
        }
      }
    }
    expect(r.checks).toMatchObject({
      sections: true,
      registration: true,
      custom: true,
    });
  },
  90000,
);

itWithModels(
  'leaves both plates alone if one board tube moves inside an unchanged rim',
  async () => {
    const {
      jobs: [job],
      recipes,
      directory,
    } = readGalleryJobs(['whitworth-wth-1s']);
    const rosters = new Map<string, IGalleryRoster>();
    for (const id of job.body.variantIds)
      rosters.set(id, await readGalleryRoster(id, C.BIPED));
    const { studio, board, stockId, geometry } = selectGalleryPrint(
      job,
      recipes,
      rosters,
      directory,
    );
    const roster = rosters.get(stockId)!;
    const status = rosterStatus(roster, false);
    const high = stripGalleryWeapons(studio.original, geometry, roster.loadout);
    const low = stripGalleryWeapons(board.original, geometry, roster.loadout);
    const fit = pairedTwinPlates(high, low, geometry, status)!;
    const lip = fit.low.removals.find(
      (r) => r.location === L.LEFT_TORSO,
    )!.face!;
    const local = invertFrame(lip.frame);
    const w = lip.wells![0];
    let moved = 0;
    const surfaces = low.surfaces.map((s) => {
      const positions = s.positions.slice();
      for (let i = 0; i < positions.length; i += 3) {
        const [x, y, z] = applyFrame(local, [
          positions[i],
          positions[i + 1],
          positions[i + 2],
        ]);
        if (
          Math.abs(y) < w.radius &&
          Math.hypot(x - w.x, z - w.z) < w.radius * 1.3
        ) {
          positions.set(applyFrame(lip.frame, [x + w.radius * 0.75, y, z]), i);
          moved++;
        }
      }
      return { ...s, positions };
    });
    expect(moved).toBeGreaterThan(0);
    expect(
      pairedTwinPlates(high, { ...low, surfaces }, geometry, status)?.low
        .removals.length,
    ).toBeUndefined();
    const missing = {
      ...status,
      weapons: status.weapons.filter((m) => m.location !== L.RIGHT_TORSO),
    };
    expect(pairedTwinPlates(high, low, geometry, missing)).toBeUndefined();
  },
  90000,
);
