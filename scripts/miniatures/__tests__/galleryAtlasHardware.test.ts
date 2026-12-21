/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type { ModuleStyle } from '@/components/gameplay/miniatureAssets/weapons';

import { seatHardware } from '@/components/gameplay/miniatureAssets/seatHardware';
import {
  groupBounds,
  surfaceDigest,
} from '@/components/gameplay/miniatureAssets/surfaces';
import {
  LEVELS,
  MountLevel,
} from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { IDENTITY_FRAME } from '@/components/gameplay/miniatureHierarchy/frames';
import {
  ChassisSource,
  HardpointAnchorKind,
  HardpointFacing,
  type ISeatHardpoint,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import type { IStockAdjustmentInput } from '../gallery/stockAdjustment';

import { atlasHardware, ATLAS_STOCK_IDS } from '../gallery/atlasHardware';
import { readGalleryRoster, rosterStatus } from '../gallery/rosters';
import { crosses, meshTree } from '../mounts/checks';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

// Only the measured plug pair and the adjacent rack are needed to size a
// replacement. The stock weapons come from the full current equipment list.
async function fixture(stockId: string, level: MountLevel) {
  const studio = level === MountLevel.Studio;
  function seat(
    id: string,
    location: L,
    section: S,
    x: number,
    y: number,
    z: number,
    scale: number,
  ): ISeatHardpoint {
    return {
      id,
      location,
      section,
      group: G.Upper,
      facing: HardpointFacing.FRONT,
      customOnly: true,
      collarFront: 1,
      anchor: {
        kind: HardpointAnchorKind.SEAT,
        seatId: id,
        rest: { ...IDENTITY_FRAME, origin: [x, y, z], scale },
      },
    };
  }
  const arm = stockId === 'atlas-as7-k' || stockId === 'atlas-as7-s3';
  const left = arm
    ? seat(
        'la-front',
        L.LEFT_ARM,
        S.LEFT_FOREARM,
        -14.34375,
        studio ? -2.56827 : -2.628638,
        33.24375,
        0.902016,
      )
    : seat(
        'lt-front',
        L.LEFT_TORSO,
        S.LEFT_TORSO,
        -9.95625,
        studio ? 2.809142 : 2.715998,
        44.71875,
        0.557375558,
      );
  const right = arm
    ? seat(
        'ra-front',
        L.RIGHT_ARM,
        S.RIGHT_FOREARM,
        14.34375,
        studio ? -2.563133 : -2.653804,
        33.24375,
        0.902016,
      )
    : seat(
        'rt-front',
        L.RIGHT_TORSO,
        S.RIGHT_TORSO,
        9.95625,
        studio ? 2.804218 : 2.727519,
        44.04375,
        1.110759494,
      );
  const rack = seat(
    'lt-front-2',
    L.LEFT_TORSO,
    S.LEFT_TORSO,
    -6.801476,
    studio ? 5.690263 : 5.701692,
    studio ? 43.345653 : 43.350224,
    0.74316741,
  );
  const front = studio ? 0.909932 : 0.893369;
  const bank: ISeatHardpoint = {
    ...rack,
    collarFront: front,
    anchor: {
      ...rack.anchor,
      rest: {
        ...rack.anchor.rest,
        forward: [0, 0.9284766908852592, 0.3713906763541037],
        up: [0, -0.3713906763541037, 0.9284766908852592],
      },
    },
    podFace: {
      width: 3.95,
      height: 7.761390682,
      front,
      profile: {
        outline: [
          [-1.7775, -1.035],
          [0.67318, -3.48569534],
          [1.90917, -3.48569534],
          [2.1725, -3.22236],
          [2.1725, 1.94462],
          [-0.15857, 4.27569534],
          [-1.51417, 4.27569534],
          [-1.7775, 4.01236],
        ],
      },
    },
    emptyCover: { width: 3.95, height: 7.761390682, depth: front + 0.44 },
  };
  const weapons = rosterStatus(
    await readGalleryRoster(stockId, C.BIPED),
    false,
  ).weapons;
  const input: IStockAdjustmentInput = {
    stockId,
    level,
    referenceId: 'atlas-as7-d',
    donorId: 'atlas-as7-d',
    modelId: 'atlas-r3',
    weapons,
    table: {
      source: ChassisSource.GALLERY_CANDIDATE,
      version: 1,
      chassisId: 'atlas-r3',
      configuration: C.BIPED,
      sections: [left.section, right.section],
      joints: [],
      hardpoints: arm ? [left, right] : [left, right, bank],
    },
  };
  return { input, left, right };
}

const bounds = (mesh: readonly IMiniatureSurface[]) =>
  groupBounds(mesh, G.Upper);
function spans(mesh: readonly IMiniatureSurface[]) {
  const { lo, hi } = bounds(mesh);
  return hi.map((v, i) => v - lo[i]);
}

const stocks = [
  ['atlas-as7-k', ['laser.er.s3', 'machine-gun.ams.s1'], ['laser.er.s3']],
  ['atlas-as7-k2', ['gauss.s2'], ['gauss.s2']],
  [
    'atlas-as7-s3',
    ['ppc.s2', 'laser.s1', 'machine-gun.ams.s1'],
    ['ppc.s2', 'laser.s1'],
  ],
  [
    'atlas-as8-d',
    ['rotary.s1.r5', 'laser.er.s1'],
    ['missile.mml.s2.r9', 'laser.er.s1'],
  ],
] as const;

for (const level of LEVELS)
  for (const [id, styles, opposite] of stocks) {
    it('retains the plate and matches opposing weapon dimensions on ' +
      id +
      ' ' +
      level, async () => {
      const { input, left, right } = await fixture(id, level);
      expect(ATLAS_STOCK_IDS).toContain(id);
      const resolve = atlasHardware(input)!;
      expect(resolve).toBeDefined();
      const original = seatHardware(left, styles, level),
        fit = resolve(left, styles, level);
      const reference = seatHardware(right, opposite, level);
      expect(surfaceDigest(fit.supports)).toEqual(
        surfaceDigest(original.supports),
      );
      expect(fit.slotFrames).toHaveLength(styles.length);
      const reversed = resolve(left, [...styles].reverse(), level);
      expect(reversed.slotFrames).toEqual(fit.slotFrames!.slice().reverse());
      for (const [i, style] of styles.entries()) {
        const gun = fit.weapons[i],
          box = bounds(gun);
        expect(surfaceDigest(reversed.weapons[styles.length - 1 - i])).toBe(
          surfaceDigest(gun),
        );
        expect(fit.slotFrames![i].forward).toEqual(left.anchor.rest.forward);
        expect(box.lo[1]).toBeCloseTo(bounds(original.weapons[i]).lo[1], 5);
        const j = opposite.findIndex((s) => s === style);
        if (j >= 0) {
          const expected = spans(reference.weapons[j]);
          spans(gun).forEach((n, k) => expect(n).toBeCloseTo(expected[k], 4));
          expect(spans(gun)[0]).toBeGreaterThan(spans(original.weapons[i])[0]);
        }
        if (fit.supports.length) {
          const plate = bounds(fit.supports);
          for (const axis of [0, 2]) {
            const center = fit.slotFrames![i].origin[axis];
            expect(center).toBeGreaterThan(plate.lo[axis]);
            expect(center).toBeLessThan(plate.hi[axis]);
          }
          expect(crosses(meshTree(gun), meshTree(fit.supports))).toBe(true);
        }
        for (const other of fit.weapons.slice(i + 1))
          expect(crosses(meshTree(gun), meshTree(other))).toBe(false);
      }
      if (id === 'atlas-as7-k2')
        expect(bounds(fit.weapons[0]).hi[0]).toBeCloseTo(
          bounds(original.weapons[0]).hi[0],
          4,
        );
      if (id === 'atlas-as7-s3')
        expect(bounds(fit.weapons[1]).lo[2]).toBeGreaterThan(
          bounds(fit.weapons[2]).hi[2],
        );
      if (id === 'atlas-as8-d') {
        expect(bounds(fit.weapons[1]).hi[0]).toBeLessThan(
          bounds(fit.weapons[0]).lo[0],
        );
        expect(spans(fit.weapons[0])[0]).toBeGreaterThan(
          spans(original.weapons[0])[0],
        );
      }
      const swapped: ModuleStyle[] = ['laser.s2', ...styles.slice(1)];
      const otherLevel =
        level === MountLevel.Board ? MountLevel.Studio : MountLevel.Board;
      for (const [s, st, l] of [
        [right, opposite, level],
        [left, swapped, level],
        [left, styles, otherLevel],
        [{ ...left }, styles, level],
      ] as const) {
        const actual = resolve(s, st, l),
          expected = seatHardware(s, st, l);
        expect(actual.slotFrames).toEqual(expected.slotFrames);
        expect(
          surfaceDigest([...actual.supports, ...actual.weapons.flat()]),
        ).toBe(
          surfaceDigest([...expected.supports, ...expected.weapons.flat()]),
        );
      }
    }, 60_000);

    it('rejects same-count substitutions, facing changes and stale carrier data on ' +
      id +
      ' ' +
      level, async () => {
      const { input, left, right } = await fixture(id, level);
      const { weapons, table } = input;
      const [first, ...rest] = weapons;
      for (const change of [
        { style: 'laser.s2' as const },
        { location: L.CENTER_TORSO },
        { isRearMounted: true },
        { instanceId: rest[0].instanceId },
      ]) {
        expect(
          atlasHardware({
            ...input,
            weapons: [{ ...first, ...change }, ...rest],
          }),
        ).toBeUndefined();
      }
      for (const key of ['donorId', 'referenceId', 'stockId', 'modelId'])
        expect(atlasHardware({ ...input, [key]: 'other' })).toBeUndefined();
      for (const target of [left, right]) {
        const moved = {
          ...target,
          anchor: {
            ...target.anchor,
            rest: {
              ...target.anchor.rest,
              scale: target.anchor.rest.scale * 1.01,
            },
          },
        };
        const hardpoints = table.hardpoints.map((s) =>
          s === target ? moved : s,
        );
        expect(
          atlasHardware({ ...input, table: { ...table, hardpoints } }),
        ).toBeUndefined();
      }
      if (left.id === 'lt-front') {
        expect(
          atlasHardware({
            ...input,
            table: { ...table, hardpoints: [left, right] },
          }),
        ).toBeUndefined();
        const bank = table.hardpoints[2];
        const { rest } = bank.anchor;
        const rolled = {
          ...bank,
          anchor: { ...bank.anchor, rest: { ...rest, up: [1, 0, 0] as const } },
        };
        expect(
          atlasHardware({
            ...input,
            table: { ...table, hardpoints: [left, right, rolled] },
          }),
        ).toBeUndefined();
      }
    }, 60_000);
  }
