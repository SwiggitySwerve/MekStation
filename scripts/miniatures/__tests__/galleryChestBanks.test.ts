/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import {
  HardpointFacing,
  SectionCutMode,
  type ISectionCut,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import type { IRemoval } from '../gallery/types';

import { confirmedChestBanks, mirroredChestWall } from '../gallery/chestBanks';
import { readGalleryJobs, readGalleryLevel } from '../gallery/inputs';
import { prepareBody } from '../gallery/prepare';
import { pairedRemovals } from '../gallery/registration';
import { distance, seatContact } from '../gallery/seats';
import { expectListedGaps, listedVariants } from './listedGaps.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

/** `probes` names the probe guns without a clear place at both levels. */
async function measure(id: string, probes: readonly string[] = []) {
  const {
    jobs: [job],
    recipes,
    directory,
  } = readGalleryJobs([id]);
  const result = (await prepareBody(job, recipes, directory, false)).record;
  const asset = job.body.models.find((m) => m.id === result.modelId)!;
  const high = readGalleryLevel(asset, 'studio', directory);
  const low = readGalleryLevel(asset, 'board', directory);
  const { studio, board } = result.levels;
  const pairs = pairedRemovals(studio.removals, board.removals);
  const confirmed = confirmedChestBanks(high, low, pairs)!;
  expect(confirmed.size).toBe(2);
  for (const root of confirmed) {
    const others = new Map(pairs);
    const original = others.get(root)!;
    others.delete(root);
    expect(confirmedChestBanks(high, low, others)).toBeUndefined();
    // A correct outline on paper cannot replace a missing original shell.
    const missing = { ...root, removedTriangles: root.removedTriangles + 1 };
    expect(
      confirmedChestBanks(high, low, new Map(others).set(missing, original)),
    ).toBeUndefined();
    expect(
      confirmedChestBanks(
        high,
        low,
        new Map(others).set(root, {
          ...original,
          removedTriangles: original.removedTriangles + 1,
        }),
      ),
    ).toBeUndefined();
    const face = root.face!;
    const fewer = { ...root, face: { ...face, wells: face.wells!.slice(1) } };
    expect(
      confirmedChestBanks(high, low, new Map(others).set(fewer, original)),
    ).toBeUndefined();
  }
  for (const level of Object.values(result.levels)) {
    expect(level.damage.lost).toContain('probe-Left Torso-front');
    expect(level.damage.surviving).toContain('probe-Right Torso-front');
    expect(level.issues).toEqual([]);
    expect(level.registrationIssues).toEqual([]);
    expect(level.sectionIssues).toEqual([]);
    expect(level.customIssues).toEqual([]);
    expect(level.probeIssues).toEqual(probes);
  }
  expect(result.details.filter((d) => d.issue)).toEqual([]);
  // Only a listed variant may have an issue, and both levels see it.
  for (const level of ['studio', 'board'] as const)
    expect(
      result.variants
        .filter((v) => v[level].length)
        .map((v) => v.stockId)
        .sort(),
    ).toEqual(listedVariants(result));
  return result;
}

it('requires matching racks below the crest, one registered wall and a clear central bearing', () => {
  const left: ISectionCut = {
    section: S.LEFT_TORSO,
    group: G.Upper,
    mode: SectionCutMode.CLIP_AND_CAP,
    plane: { point: [-7, 0, 0], normal: [-1, 0, 0] },
  };
  const right: ISectionCut = {
    ...left,
    section: S.RIGHT_TORSO,
    clipBounds: true,
    bounds: { lo: [-20, -10, 24], hi: [20, 13, 53] },
    plane: { point: [3, 0, 0], normal: [1, 0, 0] },
  };
  const a: IRemoval = {
    kind: 'shell',
    location: L.LEFT_TORSO,
    rear: false,
    center: [-5, 6, 35],
    width: 5,
    height: 9,
    reach: 3,
    openings: 12,
    removedTriangles: 150,
    capTriangles: 0,
  };
  const b: IRemoval = { ...a, location: L.RIGHT_TORSO, center: [5, 6, 35] };
  const fit = (paired: IRemoval[], other = right, neck = 40) =>
    mirroredChestWall([left, other], paired, left, neck);
  expect(fit([a, b])).toBe(-3);
  expect(mirroredChestWall([left, right], [a, b], left, 40, 0.125)).toBe(
    -3.125,
  );
  expect(mirroredChestWall([left, right], [a, b], left, 40, 1)).toBeUndefined();
  expect(fit([a])).toBeUndefined();
  expect(fit([a, b, a])).toBeUndefined();
  expect(fit([a, { ...b, openings: 9 }])).toBeUndefined();
  expect(fit([a, { ...b, reach: -3 }])).toBeUndefined();
  expect(fit([a, { ...b, center: [5, 6, 33] }])).toBeUndefined();
  expect(fit([a, b], right, 35)).toBeUndefined();
  expect(
    fit([a, b], { ...right, plane: { ...right.plane, point: [6, 0, 0] } }),
  ).toBeUndefined();
  expect(
    fit([a, b, { ...a, location: L.CENTER_TORSO, center: [-1, 5, 34] }]),
  ).toBeUndefined();
});

itWithModels(
  'places both Kaeru launchers on their measured chest sockets below the horns',
  async () => {
    // The probe PPC beside the upper right bay meets that bay's empty cover.
    const result = await measure('hatamoto-kaeru-htm-35x', [
      'collision:rt-front[plate0]/rt-front-2[0]',
    ]);
    expect(result.modelId).toBe('hatamoto-kaeru-htm-35k');
    await expectListedGaps(result);
    for (const level of Object.values(result.levels)) {
      const flanks = [];
      for (const location of [L.LEFT_TORSO, L.RIGHT_TORSO]) {
        const root = level.removals.find((r) => r.location === location)!;
        const seat = level.table.hardpoints.find(
          (s) => s.location === location && s.facing === HardpointFacing.FRONT,
        )!;
        expect(root.openings).toBe(15);
        expect(distance(seatContact(seat), root.center)).toBeLessThan(
          root.width / 10,
        );
        expect(seat.podFace?.profile?.wells).toHaveLength(15);
        expect(seat.anchor.rest.forward[2]).toBeGreaterThan(0.4);
        expect(
          seat.anchor.rest.forward[0] * Math.sign(root.center[0]),
        ).toBeGreaterThan(0.18);
        expect(seat.podFace!.height * seat.anchor.rest.scale).toBeGreaterThan(
          root.height,
        );
        const neighbor = level.table.hardpoints.find(
          (s) => s.id === seat.id + '-2',
        );
        expect(neighbor?.section).toEqual(seat.section);
        flanks.push(neighbor!);
        expect(
          level.stockPlacements.filter((p) => p.hardpointId === seat.id),
        ).toHaveLength(1);
        expect(
          level.stockPlacements.filter((p) => p.hardpointId === neighbor!.id),
        ).toHaveLength(1);
        const lower = level.table.hardpoints.find(
          (s) => s.id === seat.id + '-3',
        );
        expect(lower?.section).toEqual(seat.section);
        expect(
          level.stockPlacements.filter((p) => p.hardpointId === lower!.id),
        ).toHaveLength(1);
        expect(seatContact(neighbor!)[2]).toBeGreaterThan(
          seatContact(lower!)[2],
        );
      }
      // Both upper waist inserts should retain their mirrored bearings.
      const [left, right] = flanks.map(seatContact);
      expect(Math.hypot(left[0] + right[0], left[2] - right[2])).toBeLessThan(
        flanks[0].anchor.rest.scale / 2,
      );
    }
  },
  90000,
);

itWithModels(
  'keeps the Chi six-well inserts full size after board simplification',
  async () => {
    const result = await measure('hatamoto-chi-htm-26t');
    for (const level of Object.values(result.levels)) {
      for (const id of ['lt-front', 'rt-front']) {
        const seat = level.table.hardpoints.find((s) => s.id === id)!;
        const wells = seat.podFace!.profile!.wells!;
        expect(wells).toHaveLength(6);
        expect(
          Math.min(...wells.map((w) => w.radius * seat.anchor.rest.scale)),
        ).toBeGreaterThan(0.65);
      }
    }
    await expectListedGaps(result);
  },
  90000,
);
