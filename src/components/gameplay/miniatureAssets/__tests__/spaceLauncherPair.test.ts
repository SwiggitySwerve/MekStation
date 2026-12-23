/**
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import { IDENTITY_FRAME, composeFrames } from '../../miniatureHierarchy/frames';
import {
  HardpointAnchorKind,
  HardpointFacing,
  SeatRole,
  type ISeatHardpoint,
} from '../../miniatureHierarchy/hardpoints';
import { SectionId as S } from '../../miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '../../tabletop/mechKitParts';
import { seatHardware } from '../seatHardware';
import { spaceLauncherPair } from '../spaceLauncherPair';
import { groupBounds } from '../surfaces';
import { LEVELS } from '../weaponGeometry';

const SIZING = { tonnage: 65 };

const style = 'missile.mml.s2.r9' as const;
function bore(id: string, z: number, scale = 1): ISeatHardpoint {
  return {
    id,
    section: S.LEFT_UPPER_ARM,
    group: G.Upper,
    location: L.LEFT_ARM,
    facing: HardpointFacing.FRONT,
    role: SeatRole.PRIMARY,
    customOnly: true,
    anchor: {
      kind: HardpointAnchorKind.SEAT,
      seatId: id,
      rest: { ...IDENTITY_FRAME, origin: [0, 0, z], scale },
    },
    collarFront: 1,
    barrelFit: { width: 1.8 / scale, height: 1.8 / scale, front: 1 },
  };
}
const first = bore('first', 0, 0.885),
  adjacent = bore('adjacent', 2.27, 0.528),
  outer = bore('outer', 4.55, 0.437);
function assignments(seats: readonly ISeatHardpoint[], count = 2) {
  const ranked = seats.map((seat) => ({ seat, priority: 3 }));
  return seats.slice(0, count).map((seat) => ({ seat, style, ranked }));
}
const choose = (seats: readonly ISeatHardpoint[]) => {
  const requests = assignments(seats);
  return spaceLauncherPair(requests[1], requests, SIZING);
};

describe('spacing a pair of launchers on existing measured bores', () => {
  it('changes only the second assignment when the adjacent boxes overlap and the outer pair clears both meshes', () => {
    const seats = [first, adjacent, outer];
    const rows = assignments(seats);
    for (const level of LEVELS) {
      const bounds = seats.map((s) =>
        groupBounds(
          seatHardware(s, [style], level, SIZING).weapons[0],
          G.Upper,
        ),
      );
      expect(bounds[0].hi[2]).toBeGreaterThan(bounds[1].lo[2]);
      expect(bounds[0].hi[2]).toBeLessThan(bounds[2].lo[2]);
    }
    expect(spaceLauncherPair(rows[0], rows, SIZING)).toBe(first);
    expect(spaceLauncherPair(rows[1], rows, SIZING)).toBe(outer);
    expect(rows.map((r) => r.seat)).toEqual([first, adjacent]);
  });
  it('maximizes clear spacing in the actual rotated seat frame, keeping table order on ties', () => {
    const rotate = (s: ISeatHardpoint) => ({
      ...s,
      anchor: {
        ...s.anchor,
        rest: composeFrames(
          {
            origin: [10, 20, 30],
            forward: [0.6, 0.8, 0],
            up: [0.8, -0.6, 0],
            scale: 1.2,
          },
          s.anchor.rest,
        ),
      },
    });
    const seats = [first, adjacent, outer, bore('far', 7), bore('tied', 7)].map(
      rotate,
    );
    expect(choose(seats)).toBe(seats[3]);
  });
  it('rejects a spare when its board outline clears but studio details would cross', () => {
    const separation = LEVELS.map((level) => {
      const mesh = seatHardware(first, [style], level, SIZING).weapons[0];
      const { lo, hi } = groupBounds(mesh, first.group);
      return hi[0] - lo[0];
    });
    expect(separation[0]).toBeLessThan(separation[1]);
    const x = (separation[0] + separation[1]) / 2;
    const offset = (depth: number): ISeatHardpoint => ({
      ...first,
      id: 'edge',
      anchor: {
        ...first.anchor,
        seatId: 'edge',
        rest: { ...first.anchor.rest, origin: [x, depth, 0] },
      },
    });
    expect(choose([first, adjacent, offset(0)])).toBe(adjacent);
    expect(choose([first, offset(0), outer])).toBe(outer);
    // An apparent clearance along the bore is unsuitable if it aims at the first rack.
    expect(choose([first, adjacent, offset(-10)])).toBe(adjacent);
  });
  it('retains a clear original fit, a pair with no better clearance and all full or shared assignments', () => {
    expect(choose([first, outer, bore('far', 8)])).toBe(outer);
    expect(choose([first, adjacent, bore('crowded', 1)])).toBe(adjacent);
    const full = assignments([first, adjacent, outer], 3);
    for (const row of full)
      expect(spaceLauncherPair(row, full, SIZING)).toBe(row.seat);
    const shared = [full[0], { ...full[1], seat: first }];
    expect(spaceLauncherPair(shared[1], shared, SIZING)).toBe(first);
  });
  it('rejects a separated rack if its bore points through the first launcher', () => {
    const spare = (x: number): ISeatHardpoint => ({
      ...outer,
      anchor: {
        ...outer.anchor,
        rest: {
          ...outer.anchor.rest,
          origin: [6, -5, 0],
          forward: [x, 0.8, 0],
        },
      },
    });
    // The inward ray from (6,-5) passes through (0,3) inside the first box.
    expect(choose([first, adjacent, spare(-0.6)])).toBe(adjacent);
    const outward = spare(0.6);
    expect(choose([first, adjacent, outward])).toBe(outward);
  });
  it('never displaces a mixed or non-launcher pair, or uses a lower priority spare', () => {
    const rows = assignments([first, adjacent, outer]);
    for (const other of ['laser.s2', 'missile.mml.s2.r7'] as const) {
      expect(
        spaceLauncherPair(
          rows[1],
          [{ ...rows[0], style: other }, rows[1]],
          SIZING,
        ),
      ).toBe(adjacent);
    }
    const lasers = rows.map((r) => ({ ...r, style: 'laser.s2' as const }));
    expect(spaceLauncherPair(lasers[1], lasers, SIZING)).toBe(adjacent);
    rows[1].ranked[2].priority = 4;
    expect(spaceLauncherPair(rows[1], rows, SIZING)).toBe(adjacent);
  });
  it('never trades a measured bore for another limb, motion group, facing, unproven estimate or known placement', () => {
    const changes: Partial<ISeatHardpoint>[] = [
      { location: L.RIGHT_ARM },
      { group: G.Lower },
      { section: S.LEFT_FOREARM },
      { facing: HardpointFacing.REAR },
      { barrelFit: undefined },
      { barrelFit: { width: 2, height: 2, front: 1, estimated: true } },
      { role: SeatRole.ALTERNATE },
      { allowed: ['LRM 5'] },
      { customOnly: false },
      { podFace: { width: 2, height: 2, front: 1 } },
      { emptyCover: { width: 2, height: 2, depth: 1 } },
      { saddle: { center: [0, 0, 0], size: [1, 1, 1] } },
      { weaponLayouts: [{ slots: [{ style, frame: IDENTITY_FRAME }] }] },
    ];
    for (const change of changes)
      expect(choose([first, adjacent, { ...outer, ...change }])).toBe(adjacent);
    const layout = {
      weaponLayouts: [{ slots: [{ style, frame: IDENTITY_FRAME }] }],
    };
    expect(choose([{ ...first, ...layout }, adjacent, outer])).toBe(adjacent);
    const fixed = { ...adjacent, ...layout };
    expect(choose([first, fixed, outer])).toBe(fixed);
  });
});
