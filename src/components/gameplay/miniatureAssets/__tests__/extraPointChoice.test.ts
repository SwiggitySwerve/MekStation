/**
 * Which gun gets which connection point when a location has extra points.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { MechLocation } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration } from '@/types/unit/BattleMechInterfaces';

import type {
  IChassisHardpointTable,
  ISeatHardpoint,
} from '../../miniatureHierarchy/hardpoints';
import type { IMiniatureMount } from '../../miniatureWorkshop/loadout/types';

import {
  ChassisSource,
  HardpointAnchorKind,
  HardpointFacing,
  SeatRole,
} from '../../miniatureHierarchy/hardpoints';
import { SectionId } from '../../miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '../../tabletop/mechKitParts';
import { assembleCustomMount } from '../assembleCustomMount';
import { MountLevel } from '../weaponGeometry';
import { gunBox, gunExtents } from '../weaponSize';

// A medium mech: its medium laser is 1.9% taller on the map model.
const TONNAGE = 40;
const sizing = { tonnage: TONNAGE };
const { FRONT, REAR } = HardpointFacing;

function seat(
  id: string,
  x: number,
  more: Partial<ISeatHardpoint> = {},
): ISeatHardpoint {
  return {
    id,
    section: SectionId.RIGHT_FOREARM,
    location: MechLocation.RIGHT_ARM,
    facing: FRONT,
    group: G.Upper,
    role: SeatRole.PRIMARY,
    anchor: {
      kind: HardpointAnchorKind.SEAT,
      seatId: id,
      rest: {
        origin: [x, 2, 28],
        forward: [0, 1, 0],
        up: [0, 0, 1],
        scale: 1,
      },
    },
    ...more,
  };
}

const roomFor = (style: 'laser.s2' | 'autocannon.s3.r20') =>
  gunBox(style, sizing);
const HUGE = { width: 100, height: 100, length: 100 };

const extra = (
  id: string,
  x: number,
  room = HUGE,
  facing = FRONT,
): ISeatHardpoint => seat(id, x, { extraPoint: room, facing });

const mount = (
  instanceId: string,
  equipmentId: string,
  name: string,
  weight: number,
): IMiniatureMount => ({
  instanceId,
  equipmentId,
  name,
  weight,
  location: MechLocation.RIGHT_ARM,
});
const laser = (id: string) => mount(id, 'medium-laser', 'Medium Laser', 1);
const cannon = (id: string) => mount(id, 'ac-20', 'AC/20', 14);
const astern = (gun: IMiniatureMount) => ({ ...gun, isRearMounted: true });

function assemble(
  hardpoints: readonly ISeatHardpoint[],
  loadout: readonly IMiniatureMount[],
) {
  const table: IChassisHardpointTable = {
    version: 1,
    chassisId: 'probe',
    source: ChassisSource.PREPARED_BODY,
    configuration: MechConfiguration.BIPED,
    sections: [SectionId.RIGHT_FOREARM],
    joints: [],
    hardpoints,
  };
  const result = assembleCustomMount({
    assetId: 'probe',
    level: 'board',
    bodySurfaces: [],
    table,
    loadout,
    tonnage: TONNAGE,
  });
  return {
    at: Object.fromEntries(
      result.placements.map((p) => [p.instanceId, p.hardpointId]),
    ),
    leftOff: [...result.leftOff].sort(),
  };
}

const orders = <T>(list: readonly T[]): T[][] =>
  list.length < 2
    ? [[...list]]
    : list.flatMap((first, i) =>
        orders([...list.slice(0, i), ...list.slice(i + 1)]).map((rest) => [
          first,
          ...rest,
        ]),
      );

describe('a rear gun and extra points', () => {
  const front = seat('front', 12);
  const rearExtra = extra('rear-extra-1', 14, HUGE, REAR);

  it('takes a rear extra point where there is no ordinary rear seat', () => {
    expect(assemble([front, rearExtra], [astern(laser('a'))])).toEqual({
      at: { a: 'rear-extra-1' },
      leftOff: [],
    });
  });

  it('falls back to the front when the rear extra point is too small', () => {
    const small = extra('rear-extra-1', 14, roomFor('laser.s2'), REAR);
    expect(assemble([front, small], [astern(cannon('a'))])).toEqual({
      at: { a: 'front' },
      leftOff: [],
    });
  });

  it('fills the rear extra point, then the front seat and front extras', () => {
    const seats = [front, extra('front-extra-1', 16), rearExtra];
    const guns = ['a', 'b', 'c'].map((id) => astern(laser(id)));
    expect(assemble(seats, guns)).toEqual({
      at: { a: 'rear-extra-1', b: 'front', c: 'front-extra-1' },
      leftOff: [],
    });
  });

  it('keeps the ordinary rear seat first where there is one', () => {
    const rear = seat('rear', 10, { facing: REAR });
    expect(assemble([front, rear, rearExtra], [astern(laser('a'))])).toEqual({
      at: { a: 'rear' },
      leftOff: [],
    });
  });

  it('leaves the front seat to the front gun', () => {
    const small = extra('rear-extra-1', 14, roomFor('laser.s2'), REAR);
    const loadout = [astern(cannon('big')), astern(laser('small'))];
    expect(assemble([front, small], loadout)).toEqual({
      at: { big: 'front', small: 'rear-extra-1' },
      leftOff: [],
    });
  });

  it('uses an extra point of a facing which has no ordinary seat at all', () => {
    expect(assemble([extra('front-extra-1', 14)], [laser('a')])).toEqual({
      at: { a: 'front-extra-1' },
      leftOff: [],
    });
  });
});

describe('who overflows is chosen by fit', () => {
  const first = seat('first', 12);
  const large = extra('first-extra-1', 14);
  const small = extra('first-extra-2', 16, roomFor('laser.s2'));

  it('gives the big gun the ordinary seat in either order of the loadout', () => {
    for (const loadout of orders([laser('s'), cannon('big')]))
      expect(assemble([first, small], loadout)).toEqual({
        at: { big: 'first', s: 'first-extra-2' },
        leftOff: [],
      });
  });

  it('moves as few guns as it can and lets the earlier ones stay', () => {
    const loadout = [laser('a'), laser('b'), cannon('big')];
    expect(assemble([first, large, small], loadout)).toEqual({
      at: { a: 'first', b: 'first-extra-2', big: 'first-extra-1' },
      leftOff: [],
    });
  });

  it('holds every gun in every order', () => {
    const loadout = [laser('a'), laser('b'), cannon('big')];
    for (const order of orders(loadout))
      expect(assemble([first, large, small], order).leftOff).toEqual([]);
  });

  it('holds as many guns as fit when not all of them do', () => {
    const loadout = [laser('s'), cannon('x'), cannon('y')];
    for (const order of orders(loadout)) {
      const got = assemble([first, small], order);
      expect(got.at.s).toBe('first-extra-2');
      expect(got.leftOff).toHaveLength(1);
    }
  });

  it('pairs two guns on a reviewed point to free a seat for the third', () => {
    const slot = (x: number) => ({
      style: 'laser.s2' as const,
      frame: {
        origin: [x, 0, 0] as const,
        forward: [0, 1, 0] as const,
        up: [0, 0, 1] as const,
        scale: 1,
      },
    });
    const paired = seat('paired', 30, {
      weaponLayouts: [{ slots: [slot(-5), slot(5)] }],
    });
    for (const order of orders([laser('a'), cannon('big'), laser('b')]))
      expect(assemble([first, paired], order)).toEqual({
        at: { a: 'paired', b: 'paired', big: 'first' },
        leftOff: [],
      });
  });
});

describe('two equal launchers and a plain bay', () => {
  const plain = (width: number, height: number) =>
    seat('bay', 40, {
      podFace: { width, height, front: 0.65 },
      emptyCover: { width, height, depth: 0.8 },
    });
  const bay = plain(12, 8);
  const spare = extra('bay-extra-1', 60);
  const rack = (id: string) => mount(id, 'srm-4', 'SRM 4', 2);

  it('puts both on the bay and leaves the extra point free', () => {
    for (const order of orders([rack('a'), rack('b')]))
      expect(assemble([bay, spare], order)).toEqual({
        at: { a: 'bay', b: 'bay' },
        leftOff: [],
      });
  });

  it('gives a third one the extra point', () => {
    const loadout = [rack('a'), rack('b'), rack('c')];
    expect(assemble([bay, spare], loadout)).toEqual({
      at: { a: 'bay', b: 'bay', c: 'bay-extra-1' },
      leftOff: [],
    });
  });

  it('pairs them though another gun stands between them', () => {
    for (const order of orders([rack('a'), laser('gun'), rack('b')]))
      expect(assemble([bay, spare], order)).toEqual({
        at: { a: 'bay', b: 'bay', gun: 'bay-extra-1' },
        leftOff: [],
      });
  });

  it('takes the extra point where the bay has no room for both', () => {
    expect(assemble([plain(3, 3), spare], [rack('a'), rack('b')])).toEqual({
      at: { a: 'bay', b: 'bay-extra-1' },
      leftOff: [],
    });
  });
});

describe('the room of an extra point', () => {
  // The room as the size table gives it: that of the studio model.
  const table = gunExtents('laser.s2', MountLevel.Studio, sizing);
  const first = seat('first', 12);
  const placed = (share: number) =>
    assemble(
      [
        first,
        extra('first-extra-1', 14, {
          width: table.width * share,
          height: table.height * share,
          length: table.length * share,
        }),
      ],
      [laser('a'), laser('b')],
    ).leftOff;

  it('takes the gun it was measured for, though one model is larger', () => {
    expect(roomFor('laser.s2').height / table.height).toBeGreaterThan(1.01);
    expect(placed(1)).toEqual([]);
  });

  it('allows two parts in a hundred and no more', () => {
    expect(placed(0.985)).toEqual([]);
    expect(placed(0.975)).toEqual(['b']);
  });
});
