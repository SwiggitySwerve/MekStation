/**
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureMount } from '@/components/gameplay/miniatureWorkshop/loadout/types';

import { seatHardware } from '@/components/gameplay/miniatureAssets/seatHardware';
import { groupBounds } from '@/components/gameplay/miniatureAssets/surfaces';
import { LEVELS } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { IDENTITY_FRAME } from '@/components/gameplay/miniatureHierarchy/frames';
import {
  ChassisSource,
  HardpointAnchorKind,
  HardpointFacing,
  type ISeatHardpoint,
  type IChassisHardpointTable,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { SectionId } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration } from '@/types/unit/BattleMechInterfaces';

import { refineSeats, exerciseLoadout } from '../gallery/refine';
import { crosses, meshTree } from '../mounts/checks';

/** The mech's tonnage sets every gun's size. */
const TONNAGE = 75;
const SIZING = { tonnage: TONNAGE };

const moved = (x: number): ISeatHardpoint => ({
  id: 'la-front',
  section: SectionId.LEFT_FOREARM,
  location: L.LEFT_ARM,
  group: MechPartGroup.Upper,
  facing: HardpointFacing.FRONT,
  anchor: {
    kind: HardpointAnchorKind.SEAT,
    seatId: 'la-front',
    rest: { ...IDENTITY_FRAME, origin: [x, 0, 0] },
  },
});
const table = {
  version: 1,
  source: ChassisSource.GALLERY_CANDIDATE,
  configuration: MechConfiguration.BIPED,
  chassisId: 'artist',
  sections: [SectionId.LEFT_FOREARM],
  joints: [],
  hardpoints: [moved(-1)],
} as const;
const sets: IMiniatureMount[][] = ['PPC', 'Medium Laser'].map((name) => [
  { instanceId: name, equipmentId: name, location: L.LEFT_ARM, name },
]);
const xOf = (t: IChassisHardpointTable) =>
  (t.hardpoints[0] as ISeatHardpoint).anchor.rest.origin[0];

describe('automatic placement retries', () => {
  it.each(LEVELS)(
    'fits the shared plate and its guns to the printed collar beside a second barrel on %s',
    (level) => {
      const seat = (x: number) => ({
        ...moved(x),
        collarFront: 1,
        barrelFit: { width: 2, height: 1.5, front: 1.2 },
      });
      const pair = seatHardware(
        seat(0),
        ['autocannon.lb-x.s2.r10', 'laser.s2'],
        level,
        SIZING,
      );
      const neighbor = seatHardware(seat(-2.2), ['laser.s2'], level, SIZING);
      const shell = meshTree(neighbor.weapons[0]);
      const plate = meshTree(pair.supports);
      expect(crosses(plate, shell)).toBe(false);
      expect(pair.weapons).toHaveLength(2);
      for (const gun of pair.weapons) {
        expect(crosses(plate, meshTree(gun))).toBe(true);
        expect(crosses(shell, meshTree(gun))).toBe(false);
      }
      expect(
        crosses(meshTree(pair.weapons[0]), meshTree(pair.weapons[1])),
      ).toBe(false);
      const { lo, hi } = groupBounds(
        [...pair.supports, ...pair.weapons.flat()],
        MechPartGroup.Upper,
      );
      expect(hi[0] - lo[0]).toBeCloseTo(2, 4);
      expect(hi[2] - lo[2]).toBeCloseTo(1.5, 4);
      const ordinary = seatHardware(
        moved(0),
        ['autocannon.lb-x.s2.r10', 'laser.s2'],
        level,
        SIZING,
      );
      const wide = groupBounds(ordinary.supports, MechPartGroup.Upper);
      expect(wide.hi[0] - wide.lo[0]).toBeGreaterThan(2.8);
    },
  );
  it('chooses a better measured patch without moving a blocked gun onto an already good variant', () => {
    const verify = (
      mounts: readonly IMiniatureMount[],
      candidate: IChassisHardpointTable,
    ) => {
      if (xOf(candidate) === -1 && mounts[0].name === 'PPC')
        return ['blocked:la-front[0]', 'twist:la-front@2'];
      if (xOf(candidate) === -2 && mounts[0].name === 'Medium Laser')
        return ['floating:la-front[0]'];
      return [];
    };
    const bad = refineSeats(table, sets, verify, () => [moved(-2)]);
    expect(xOf(bad.table)).toBe(-1);
    expect(bad.issues).toEqual([
      ['blocked:la-front[0]', 'twist:la-front@2'],
      [],
    ]);
    const improved = refineSeats(table, sets, verify, () => [
      moved(-2),
      moved(-3),
      moved(-4),
    ]);
    expect(xOf(improved.table)).toBe(-3);
    expect(improved.issues).toEqual([[], []]);
    expect(xOf(table)).toBe(-1);
    expect(improved.moved).toEqual(['la-front']);
  });
  it('does not run a search on passing hardware or silently accept a missing weapon', () => {
    const next = jest.fn(() => [moved(-2)]);
    expect(refineSeats(table, sets, () => [], next).table).toBe(table);
    expect(
      refineSeats(table, sets, () => ['missing:mount-id'], next).issues[0],
    ).toEqual(['missing:mount-id']);
    expect(next).not.toHaveBeenCalled();
  });
  it('exercises every physical location and real rear-facing head weapons without inventing quad arms', () => {
    const probe = exerciseLoadout(MechConfiguration.QUAD, [
      L.HEAD,
      L.CENTER_TORSO,
    ]);
    expect(
      probe.filter((w) => w.location === L.HEAD).map((w) => w.isRearMounted),
    ).toEqual([false, true]);
    expect(probe.filter((w) => w.location === L.CENTER_TORSO)).toHaveLength(2);
    expect(probe.some((w) => w.location === L.REAR_RIGHT_LEG)).toBe(true);
    expect(probe.some((w) => w.location === L.LEFT_ARM)).toBe(false);
    expect(new Set(probe.map((w) => w.instanceId)).size).toBe(probe.length);
  });
});
