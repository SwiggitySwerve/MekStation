/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { assembleCustomMount } from '@/components/gameplay/miniatureAssets/assembleCustomMount';
import { seatHardware } from '@/components/gameplay/miniatureAssets/seatHardware';
import { surfaceDigest } from '@/components/gameplay/miniatureAssets/surfaces';
import {
  LEVELS,
  MountLevel,
  transformByFrame,
} from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { weaponModuleStyle } from '@/components/gameplay/miniatureAssets/weaponStyle';
import { invertFrame } from '@/components/gameplay/miniatureHierarchy/frames';
import {
  ChassisSource,
  HardpointFacing,
  HEEL_INSET,
  hardpointTableErrors,
  isBareShoulder,
  SectionCutMode,
  type IChassisHardpointTable,
  type ISeatHardpoint,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import { fitBlankPanel, retainedPanel } from '../gallery/blankPanel';
import { fitChestDoors } from '../gallery/chestDoors';
import { readGalleryJobs } from '../gallery/inputs';
import { detailComparison } from '../gallery/registration';
import { readGalleryRoster, type IGalleryRoster } from '../gallery/rosters';
import { makeSeat } from '../gallery/seats';
import { selectGalleryPrint } from '../gallery/selection';
import { frontFace } from '../gallery/stripCandidates';
import { stripMesh } from '../gallery/stripMesh';
import { createGalleryVerifier } from '../gallery/verify';

/** The mech's tonnage sets every gun's size. */
const TONNAGE = 55;
const SIZING = { tonnage: TONNAGE };

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

const seeds = ([L.LEFT_TORSO, L.RIGHT_TORSO] as const).map((location, i) =>
  makeSeat({
    sample: {
      location,
      section: i ? S.RIGHT_TORSO : S.LEFT_TORSO,
      group: G.Upper,
      at: [i ? 5 : -5, 7, 36],
      pixel: 0,
      incidence: 1,
    },
    score: 0,
    scale: 1,
    forward: [0, Math.cos(0.17), Math.sin(0.17)],
    up: [0, -Math.sin(0.17), Math.cos(0.17)],
  }),
);

function candidate(
  hardpoints: readonly ISeatHardpoint[],
): IChassisHardpointTable {
  return {
    version: 1,
    chassisId: 'closed-door',
    source: ChassisSource.GALLERY_CANDIDATE,
    configuration: C.BIPED,
    joints: [],
    sections: [S.LEFT_TORSO, S.RIGHT_TORSO],
    hardpoints,
  };
}

const panel = fitBlankPanel(seeds[0], 3, 7);
const door = {
  ...panel,
  emptyCover: { ...panel.emptyCover!, retainDoor: true as const },
};

it('keeps a measured insert in its own seat frame over the retained wall', () => {
  const { anchor } = seeds[0];
  const seat = {
    ...seeds[0],
    anchor: { ...anchor, rest: { ...anchor.rest, scale: 1.75 } },
  };
  const fit = { width: 4, height: 3, front: 0.8 };
  const converted = retainedPanel({ ...seat, barrelFit: fit });
  expect(converted.anchor).toEqual(seat.anchor);
  expect(converted).not.toHaveProperty('barrelFit');
  expect(converted.podFace).toEqual(fit);
  expect(converted.collarFront).toBe(fit.front);
  expect(converted.emptyCover).toEqual({
    width: fit.width,
    height: fit.height,
    depth: fit.front + HEEL_INSET,
    retainDoor: true,
  });
  expect(() => retainedPanel(seat)).toThrow(/measurement/);
  for (const change of [{ estimated: true as const }, { front: HEEL_INSET }])
    expect(() =>
      retainedPanel({ ...seat, barrelFit: { ...fit, ...change } }),
    ).toThrow(/measurement/);
});

it('accepts only an explicit closed door on a plain front gallery torso panel', () => {
  const table = candidate([door]);
  expect(hardpointTableErrors(table)).toEqual([]);
  for (const invalid of [
    { ...table, source: ChassisSource.PREPARED_BODY },
    ...[
      { emptyCover: { ...door.emptyCover, retainDoor: false } },
      { emptyCover: { ...door.emptyCover, retainDoor: 'true' } },
      { emptyCover: { ...door.emptyCover, width: 1 } },
      { podFace: undefined },
      { podFace: { ...door.podFace, profile: {} } },
      { facing: HardpointFacing.REAR },
      { location: L.LEFT_ARM, section: S.LEFT_FOREARM },
    ].map((change) => ({ ...table, hardpoints: [{ ...door, ...change }] })),
  ]) {
    expect(hardpointTableErrors(invalid)).toContainEqual(
      expect.stringContaining('retainDoor'),
    );
  }
});

it('allows a closed upper-arm panel only inside its own whole-pod cut', () => {
  const section = S.LEFT_UPPER_ARM;
  const arm = { ...door, section, location: L.LEFT_ARM };
  const cut = {
    section,
    group: G.Upper,
    mode: SectionCutMode.REMOVE_SHELLS,
    bounds: { lo: [-10, 0, 30], hi: [-1, 10, 42] },
    plane: { point: [-10, 0, 30], normal: [0, 1, 0] },
  } as const;
  const table = {
    ...candidate([arm]),
    sections: [section],
    sectionCuts: [cut],
  };
  expect(hardpointTableErrors(table)).toEqual([]);
  expect(
    isBareShoulder({ ...arm, emptyCover: undefined, podFace: undefined }),
  ).toBe(false);
  for (const invalid of [
    { ...table, source: ChassisSource.PREPARED_BODY },
    { ...table, sectionCuts: [] },
    ...[
      { section: S.RIGHT_UPPER_ARM },
      { group: G.Lower },
      { mode: SectionCutMode.CLIP_AND_CAP },
      { bounds: undefined },
      { plane: undefined },
      { plane: { ...cut.plane, normal: [0, -1, 0] } },
      { bounds: { lo: [1, 0, 30], hi: [10, 10, 42] } },
    ].map((change) => ({ ...table, sectionCuts: [{ ...cut, ...change }] })),
    ...[
      { facing: HardpointFacing.REAR },
      { section: S.LEFT_FOREARM },
      { customOnly: false },
      { allowed: ['launcher'] },
      { podFace: { ...arm.podFace, profile: {} } },
      { collarFront: 9 },
      { emptyCover: { ...arm.emptyCover, width: 1 } },
    ].map((change) => ({ ...table, hardpoints: [{ ...arm, ...change }] })),
  ])
    expect(hardpointTableErrors(invalid)).toContainEqual(
      expect.stringContaining('retainDoor'),
    );
});

it('flags a mismatched empty door even when both levels have identical dimensions', () => {
  expect(detailComparison([door], [door])[0].issue).toBeUndefined();
  expect(detailComparison([door], [panel])[0].issue).toBe(
    'seat-detail:' + panel.id,
  );
});

it.each(LEVELS)(
  'preserves the %s backing when occupied and covers ordinary empty panels',
  (level) => {
    expect(
      seatHardware(panel, [], level, SIZING).supports.length,
    ).toBeGreaterThan(0);
    const input = {
      tonnage: TONNAGE,
      assetId: 'panel',
      bodySurfaces: [],
      level,
      loadout: [],
    };
    expect(
      assembleCustomMount({ ...input, table: candidate([panel]) }).emptyCovers,
    ).toEqual([panel.id]);
    expect(
      assembleCustomMount({ ...input, table: candidate([door]) }).emptyCovers,
    ).toEqual([]);
    const empty = seatHardware(door, [], level, SIZING);
    expect(empty.supports.length).toBe(0);
    expect(empty.weapons.length).toBe(0);
    for (const style of ['missile.lrm.s2.r10', 'laser.s2'] as const) {
      const hardware = (seat: ISeatHardpoint) => {
        const { supports, weapons } = seatHardware(
          seat,
          [style],
          level,
          SIZING,
        );
        return surfaceDigest([...supports, ...weapons.flat()]);
      };
      expect(hardware(door)).toBe(hardware(panel));
    }
  },
);

async function dervishDoors(ids: string[]) {
  const {
    jobs: [job],
    recipes,
    directory,
  } = readGalleryJobs([ids[0]]);
  const rosters = new Map<string, IGalleryRoster>();
  for (const id of ids) rosters.set(id, await readGalleryRoster(id, C.BIPED));
  const body = { ...job.body, models: [job.asset], variantIds: ids };
  const print = selectGalleryPrint(
    { ...job, body },
    recipes,
    rosters,
    directory,
  );
  const stock = rosters.get(ids[0])!.loadout;
  function measure(level: MountLevel, reference?: readonly ISeatHardpoint[]) {
    const { strip, paired } = print[level];
    const bodySurfaces = strip.surfaces;
    const fit = fitChestDoors({
      surfaces: bodySurfaces,
      geometry: print.geometry,
      cuts: [],
      paired,
      stock,
      reference,
    });
    expect(fit).toBeDefined();
    return { tonnage: TONNAGE, doors: fit!.place(seeds), bodySurfaces };
  }
  return { job, rosters, measure };
}

itWithModels(
  'clears the raised Dervish latch at the edge of the sixth board LRM tube',
  async () => {
    const { measure } = await dervishDoors(['dervish-dv-6m']);
    const studio = measure(MountLevel.Studio).doors;
    const { doors, bodySurfaces } = measure(MountLevel.Board, studio);
    const [left, right] = doors;
    const { rest } = left.anchor;
    const [rack] = seatHardware(
      left,
      ['missile.lrm.s2.r10'],
      MountLevel.Board,
      SIZING,
    ).weapons;
    const local = invertFrame(rest);
    const latch = stripMesh(transformByFrame(bodySurfaces, local), G.Upper);
    const bank = stripMesh(transformByFrame(rack, local), G.Upper);
    // Measured in seat units. The center is clear even on the faulty fit.
    // Just outside the dark floor, the steel dips behind the latch corner.
    for (const [x, z] of [
      [0.93, 0],
      [0.55565, 0.5046],
    ]) {
      const depth = frontFace(latch, undefined, x, z, 1).depth;
      expect(Number.isFinite(depth)).toBe(true);
      expect(frontFace(bank, undefined, x, z, 1).depth).toBeGreaterThan(depth);
    }
    expect(rest.forward).toEqual(studio[0].anchor.rest.forward);
    expect(rest.up).toEqual(studio[0].anchor.rest.up);
    expect(
      (left.podFace!.front - studio[0].podFace!.front) * rest.scale,
    ).toBeCloseTo(0.00165908, 6);
    expect(right.podFace!.front).toBe(studio[1].podFace!.front);
    expect(studio[0].podFace!.front).toBe(studio[1].podFace!.front);
  },
  60000,
);

itWithModels(
  'keeps the artist latches visible on unoccupied Dervish torso doors at both levels',
  async () => {
    const { job, rosters, measure } = await dervishDoors([
      'dervish-dv-6m',
      'dervish-dv-6mr',
      'dervish-dv-7d',
      'dervish-dv-9d',
    ]);
    let reference: readonly ISeatHardpoint[] | undefined;
    for (const level of [MountLevel.Studio, MountLevel.Board]) {
      const { doors, bodySurfaces } = measure(level, reference);
      expect(doors.map((seat) => seat.emptyCover?.retainDoor)).toEqual([
        true,
        true,
      ]);
      reference = doors;
      const table = candidate(doors);
      expect(hardpointTableErrors(table)).toEqual([]);
      const input = {
        tonnage: TONNAGE,
        assetId: job.asset.id,
        level,
        table,
        bodySurfaces,
      };
      const empty = assembleCustomMount({ ...input, loadout: [] });
      expect(empty.emptyCovers).toEqual([]);
      expect(empty.surfaces === bodySurfaces).toBe(true);
      const verifier = createGalleryVerifier(
        bodySurfaces,
        table,
        level,
        TONNAGE,
      );
      expect(verifier.checkLoadout([])).toEqual([]);
      const unseated = new Set<string>();
      for (const [variant, { loadout }] of rosters) {
        const racks = loadout.filter(
          (m) =>
            weaponModuleStyle(m) &&
            doors.some((s) => s.location === m.location),
        );
        expect(new Set(racks.map((m) => m.location))).toEqual(
          new Set([L.LEFT_TORSO, L.RIGHT_TORSO]),
        );
        for (const order of [racks, racks.slice().reverse()]) {
          for (const omit of [undefined, L.LEFT_TORSO, L.RIGHT_TORSO]) {
            const fitted = order.filter((m) => m.location !== omit);
            const result = assembleCustomMount({ ...input, loadout: fitted });
            // A torso's second rack has no seat until its extra point
            // exists; this goes away with the point.
            const spare = fitted
              .filter(
                (m, i) =>
                  fitted.findIndex((o) => o.location === m.location) !== i,
              )
              .map((m) => m.instanceId);
            for (const id of spare) unseated.add(variant + ' ' + id);
            expect(result.placements.map((p) => p.instanceId)).toEqual(
              fitted
                .map((m) => m.instanceId)
                .filter((id) => !spare.includes(id)),
            );
            expect(result.leftOff).toEqual(spare);
            expect(result.emptyCovers).toEqual([]);
            expect(verifier.checkLoadout(fitted)).toEqual(
              spare.map((id) => 'missing:' + id),
            );
          }
        }
      }
      // Either copy of the DV-9D's two, by the order they were listed in.
      expect([...unseated].sort()).toEqual(
        ['Left', 'Right'].flatMap((side) =>
          [0, 1].map((n) => `dervish-dv-9d mount:${side} Torso:mml-5:${n}`),
        ),
      );
    }
  },
  60000,
);
