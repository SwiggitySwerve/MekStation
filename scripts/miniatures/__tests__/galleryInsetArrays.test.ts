/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import {
  applyFrame,
  invertFrame,
} from '@/components/gameplay/miniatureHierarchy/frames';
import { SectionCutMode as Mode } from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import { readGalleryJobs } from '../gallery/inputs';
import { pairedInsetArrays } from '../gallery/insetArrays';
import { prepareBody } from '../gallery/prepare';
import {
  readGalleryRoster,
  rosterStatus,
  type IGalleryRoster,
} from '../gallery/rosters';
import { distance } from '../gallery/seats';
import { selectGalleryPrint } from '../gallery/selection';
import { stripGalleryWeapons } from '../gallery/strip';
import { expectListedGaps } from './listedGaps.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

for (const [id, count, locations, style, kind] of [
  [
    'hatamoto-suna-htm-30s',
    20,
    [L.LEFT_TORSO, L.RIGHT_TORSO],
    'missile.mrm.s3.r20',
    'shell',
  ],
  [
    'hatamoto-godai-htm-30z',
    15,
    [L.LEFT_ARM],
    'missile.extended.s2.r15',
    'trim',
  ],
] as const) {
  itWithModels(
    'fits the printed ' + id + ' launcher without leaving stock bores behind',
    async () => {
      const {
        jobs: [job],
        recipes,
        directory,
      } = readGalleryJobs([id]);
      const { record: r } = await prepareBody(job, recipes, directory, false);
      expect(r.modelId).toBe(id);
      expect(r.approved).toBe(false);
      for (const location of locations) {
        const face = r.levels.studio.removals.find(
          (r) => r.location === location,
        )?.face;
        expect(face?.wells).toHaveLength(count);
        for (const l of [r.levels.studio, r.levels.board]) {
          const removed = l.removals.filter((r) => r.location === location);
          expect(removed).toHaveLength(1);
          expect(removed[0]).toMatchObject({ kind, openings: count });
          if (kind === 'trim')
            expect(removed[0].capTriangles).toBeGreaterThan(0);
          const seat = l.table.hardpoints.find(
            (s) => s.location === location && s.podFace,
          );
          expect(seat?.podFace?.profile?.wells).toHaveLength(count);
          expect(
            l.stockPlacements
              .filter((p) => p.hardpointId === seat!.id)
              .map((p) => p.style),
          ).toEqual([style]);
          const pod = seat!.podFace!;
          expect(seat!.anchor.rest.forward).toEqual(face!.frame.forward);
          expect(
            l.registrationIssues.filter((i) =>
              i.startsWith('seat-collar:' + location + ':'),
            ),
          ).toEqual([]);
          if (kind === 'shell') {
            expect(pod.profile!.centerSeam).toBe(true);
            expect(face!.frame.forward[2]).toBeCloseTo(0.438, 2);
          } else {
            expect(
              l.table.sectionCuts?.find((c) => c.section === S.LEFT_FOREARM)
                ?.mode,
            ).toBe(Mode.REMOVE_SHELLS);
            expect(removed[0].reach).toBeGreaterThan(5.4);
            expect(removed[0].reach).toBeLessThan(5.8);
          }
          for (const [i, w] of pod.profile!.wells!.entries()) {
            const ref = face!.wells![i];
            expect(
              distance(
                applyFrame(face!.frame, [ref.x, 0, ref.z]),
                applyFrame(seat!.anchor.rest, [w.x, pod.front, w.z]),
              ),
            ).toBeLessThan(1e-5);
          }
        }
      }
      expect(r.checks.custom).toBe(true);
      await expectListedGaps(r);
    },
    120000,
  );
}

itWithModels(
  'retains the Suna chest pair if a board opening is filled',
  async () => {
    const id = 'hatamoto-suna-htm-30s';
    const {
      jobs: [job],
      recipes,
      directory,
    } = readGalleryJobs([id]);
    const rosters = new Map<string, IGalleryRoster>();
    for (const key of job.body.variantIds)
      rosters.set(key, await readGalleryRoster(key, C.BIPED));
    const roster = rosters.get(id)!;
    const { studio, board, geometry } = selectGalleryPrint(
      job,
      recipes,
      rosters,
      directory,
    );
    const high = stripGalleryWeapons(studio.original, geometry, roster.loadout);
    const low = stripGalleryWeapons(board.original, geometry, roster.loadout);
    const status = rosterStatus(roster, false);
    const lip = studio.strip.removals.find(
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
          Math.hypot(x - w.x, z - w.z) < 1.3 * w.radius &&
          y < -w.radius / 3 &&
          y > -w.radius * 1.4
        ) {
          positions.set(applyFrame(lip.frame, [x, y * 0.08, z]), i);
          moved++;
        }
      }
      return { ...s, positions };
    });
    expect(moved).toBeGreaterThan(0);
    expect(
      pairedInsetArrays(high, { ...low, surfaces }, geometry, status)?.confirmed
        .size,
    ).toBeUndefined();
    expect(pairedInsetArrays(high, low, geometry, status)?.confirmed.size).toBe(
      2,
    );
  },
  90000,
);
