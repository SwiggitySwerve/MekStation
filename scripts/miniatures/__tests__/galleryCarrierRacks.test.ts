/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import {
  applyFrame,
  invertFrame,
} from '@/components/gameplay/miniatureHierarchy/frames';
import { SectionCutMode } from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import { pairedCarrierRacks } from '../gallery/carrierRacks';
import { readGalleryJobs } from '../gallery/inputs';
import { prepareBody } from '../gallery/prepare';
import { readGalleryRoster, rosterStatus } from '../gallery/rosters';
import { distance } from '../gallery/seats';
import { selectGalleryPrint } from '../gallery/selection';
import { stripGalleryWeapons } from '../gallery/strip';
import { frontFace } from '../gallery/stripCandidates';
import { stripMesh, StripEdits } from '../gallery/stripMesh';
import { expectListedGaps } from './listedGaps.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

const id = 'balius-prime';
const stock = 'balius-u';

function sources() {
  const {
    jobs: [job],
    recipes,
    directory,
  } = readGalleryJobs([id]);
  // The full gallery pass checks the other five variants. Compare only
  // the default chassis and the paired-carrier print in this regression.
  const variantIds = [id, stock];
  const body = {
    ...job.body,
    variantIds,
    models: job.body.models.filter((m) => variantIds.includes(m.id)),
  };
  return { job: { ...job, body }, recipes, directory };
}

itWithModels(
  'keeps both printed torpedo plates on each sloping Balius carrier, and the extra laser on the left torso',
  async () => {
    const { job, recipes, directory } = sources();
    const { record } = await prepareBody(job, recipes, directory, false);
    expect(record.modelId).toBe('balius-u');
    expect(record.checks.paired).toBe(4);
    expect(record.approved).toBe(false);
    expect(record.variants).toHaveLength(2);
    await expectListedGaps(record);
    for (const level of [record.levels.studio, record.levels.board]) {
      const { table, stockPlacements } = level;
      expect(level.sectionIssues).toEqual([]);
      expect(level.registrationIssues).toEqual([]);
      expect(level.customIssues).toEqual([]);
      expect(
        level.warnings.filter((w) => w.startsWith('strip-launcher:')),
      ).toEqual([]);
      expect(level.warnings).toEqual(
        expect.arrayContaining([
          'strip-unresolved:Left Torso:front:0/1',
          'strip-unresolved:Head:front:0/1',
          'source-outlet:Right Torso:unmatched',
        ]),
      );
      const laser = stockPlacements.filter((p) => p.style === 'laser.er.s3');
      expect(laser).toHaveLength(1);
      expect(
        table.hardpoints.find((s) => s.id === laser[0].hardpointId)?.location,
      ).toBe(L.LEFT_TORSO);
      for (const side of [L.LEFT_TORSO, L.RIGHT_TORSO]) {
        const seats = table.hardpoints.filter(
          (s) => s.location === side && s.podFace,
        );
        expect(seats).toHaveLength(2);
        const roots = record.levels.studio.removals.filter(
          (r) => r.location === side,
        );
        expect(roots).toHaveLength(2);
        for (const seat of seats) {
          const { forward, scale } = seat.anchor.rest;
          expect(
            Math.abs((Math.atan2(forward[0], forward[1]) * 180) / Math.PI),
          ).toBeCloseTo(8.68, 1);
          expect((Math.asin(forward[2]) * 180) / Math.PI).toBeCloseTo(-4.98, 1);
          expect(
            stockPlacements
              .filter((p) => p.hardpointId === seat.id)
              .map((p) => p.style),
          ).toEqual(['missile.torpedo.s1.r6']);
          const cut = table.sectionCuts?.find(
            (c) => c.section === seat.section,
          );
          expect(cut?.mode).toBe(SectionCutMode.REMOVE_SHELLS);
          const pod = seat.podFace!;
          expect(pod.profile!.wells).toHaveLength(6);
          const original = roots.find(
            (r) =>
              r.face?.frame.forward.every((v, i) => v === forward[i]) &&
              distance(seat.anchor.rest.origin, r.center) < scale,
          )!;
          expect(original).toBeDefined();
          for (const [i, w] of pod.profile!.wells!.entries()) {
            const ref = original.face!.wells![i];
            expect(
              distance(
                applyFrame(seat.anchor.rest, [w.x, pod.front, w.z]),
                applyFrame(original.face!.frame, [ref.x, 0, ref.z]),
              ),
            ).toBeLessThan(1e-5);
          }
        }
      }
      expect(new Set(stockPlacements.map((p) => p.hardpointId)).size).toBe(6);
    }
    expect(
      record.levels.board.removals.filter((r) => !r.face?.wells),
    ).toHaveLength(1);
  },
  120000,
);

itWithModels(
  'withholds all outer plates when one board bore, attachment or launcher request disagrees',
  async () => {
    const { job, recipes, directory } = sources();
    const roster = await readGalleryRoster(stock, C.QUAD);
    const status = rosterStatus(roster, false);
    const pick = selectGalleryPrint(
      job,
      recipes,
      new Map([
        [id, await readGalleryRoster(id, C.QUAD)],
        [stock, roster],
      ]),
      directory,
    );
    const { board, studio, geometry } = pick;
    const a = stripGalleryWeapons(studio.original, geometry, roster.loadout);
    const b = stripGalleryWeapons(board.original, geometry, roster.loadout);
    const base = pairedCarrierRacks(a, b, board.original, geometry, status);
    expect(base?.pairs.size).toBe(4);
    // The extra printed gun points through the gap in the right carrier.
    // Its socket must survive. It never counts as the requested left laser.
    const depth = (data: typeof b) =>
      frontFace(stripMesh(data.surfaces, G.Lower), undefined, 9.66, 32.66, 1)
        .depth;
    for (const [original, stripped] of [
      [a, base!.high],
      [b, base!.low],
    ]) {
      expect(depth(original)).toBeGreaterThan(14);
      expect(depth(stripped)).toBeGreaterThan(9);
      expect(depth(stripped)).toBeLessThan(10);
      expect(stripped.removals).toHaveLength(4);
      expect(stripped.warnings).toContain(
        'strip-unresolved:Left Torso:front:0/1',
      );
    }
    const mesh = stripMesh(b.surfaces, G.Lower);
    const face = frontFace(mesh, undefined, 9.66, 32.66, 1);
    const edit = new StripEdits(mesh);
    const lens = mesh.shells[face.shell!];
    expect(lens.lo[1]).toBeGreaterThan(13);
    expect(edit.remove(lens.triangles)).toBe(true);
    const missing = pairedCarrierRacks(
      a,
      { ...b, surfaces: edit.apply(b.surfaces) },
      board.original,
      geometry,
      status,
    );
    expect(missing?.pairs.size).toBe(4);
    expect(depth(missing!.high)).toBeGreaterThan(14);
    for (const data of [missing!.high, missing!.low])
      expect(data.warnings).not.toContain(
        'source-outlet:Right Torso:unmatched',
      );
    const absent = {
      ...status,
      weapons: status.weapons.filter(
        (w) => w.instanceId !== 'mount:Left Torso:srt-6:1',
      ),
    };
    expect(
      pairedCarrierRacks(a, b, board.original, geometry, absent),
    ).toBeUndefined();
    const shifted = {
      ...b,
      removals: b.removals.map((r, i) =>
        i
          ? r
          : {
              ...r,
              center: [r.center[0], r.center[1] + 0.2, r.center[2]] as const,
            },
      ),
    };
    expect(
      pairedCarrierRacks(a, shifted, board.original, geometry, status),
    ).toBeUndefined();
    // Raise a coarse well's floor in a copy of the original. The two raw
    // measurements stay untouched and the envelope still matches.
    const plate = Array.from(base!.pairs).find(
      ([coarse]) => !coarse.face?.wells,
    )![1];
    const lip = plate.face!,
      well = lip.wells![0];
    const local = invertFrame(lip.frame);
    const blocked = board.original.map((s) => {
      const positions = s.positions.slice();
      for (let i = 0; i < positions.length; i += 3) {
        const [x, y, z] = applyFrame(local, [
          positions[i],
          positions[i + 1],
          positions[i + 2],
        ]);
        if (
          Math.hypot(x - well.x, z - well.z) < well.radius * 1.25 &&
          y < -well.radius / 2 &&
          y > -2 * well.radius
        )
          positions[i + 1] -= y / lip.frame.forward[1];
      }
      return { ...s, positions };
    });
    expect(
      pairedCarrierRacks(a, b, blocked, geometry, status)?.pairs.size,
    ).toBeUndefined();
    expect(a.removals).toHaveLength(2);
    expect(b.removals).toHaveLength(2);
  },
  60000,
);
