/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import {
  applyFrame,
  IDENTITY_FRAME,
  type FrameVec3,
} from '@/components/gameplay/miniatureHierarchy/frames';
import {
  ChassisSource,
  HardpointAnchorKind,
  HardpointFacing,
  type ISeatHardpoint,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { SectionId } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration } from '@/types/unit/BattleMechInterfaces';

import type { GalleryTable, Loadout } from '../gallery/refine';
import type { IRemoval } from '../gallery/types';

import { pairedBarrel, pairedEnvelope } from '../gallery/barrels';
import { pairedArmFit } from '../gallery/pairedArmFit';
import { HEEL_INSET } from '../gallery/seats';
import { refineSocketContacts } from '../gallery/socketContacts';

function shaft(x: number, yaw: number, y = 2, width = 2, reach = 6): IRemoval {
  const center: FrameVec3 = [x, y, 24];
  const frame = {
    ...IDENTITY_FRAME,
    origin: center,
    forward: [yaw, Math.sqrt(1 - yaw * yaw), 0] as FrameVec3,
  };
  return {
    location: x > 0 ? L.RIGHT_ARM : L.LEFT_ARM,
    kind: 'shell',
    rear: false,
    center,
    width,
    height: width,
    removedTriangles: 120,
    capTriangles: 0,
    reach: reach * frame.forward[1],
    axis: {
      frame: { ...frame, origin: applyFrame(frame, [0, reach, 0]) },
      reach,
      width,
      height: width,
    },
  };
}

/** Simplify the collar toward the muzzle without altering the mouth. */
function shorter(studio: IRemoval, shift = 0.24): IRemoval {
  const axis = studio.axis!;
  const reach = axis.reach - shift;
  return {
    ...studio,
    center: applyFrame(axis.frame, [0, -reach, 0]),
    reach: reach * axis.frame.forward[1],
    axis: { ...axis, reach },
  };
}

const left = shaft(-11, 0.07);
const right = shaft(17, 0.1, 4, 2.01, 6.94);
const coarse = shorter(right);
const guns = [
  { location: L.LEFT_ARM, style: 'ppc.er.s2', isRearMounted: false },
  { location: L.RIGHT_ARM, style: 'ppc.er.s2', isRearMounted: false },
] as const;
const loadout = [
  ...guns,
  ...guns.map((g) => ({ ...g, style: 'laser.s2' as const })),
];

describe('matching arm weapons with a shorter board collar', () => {
  it('keeps an independently observed tilted bore and its own exposure on a differently posed wrist', () => {
    expect(pairedBarrel(coarse, right)).toBeUndefined();
    expect(pairedEnvelope(coarse, right)).toBeUndefined();
    const fit = pairedArmFit(
      coarse,
      right,
      new Map([
        [coarse, right],
        [left, left],
      ]),
      guns,
      [guns],
    );
    expect(fit.axis).toBe(right.axis);
    expect(fit.axis?.reach).not.toEqual(left.axis?.reach);
    expect(fit.envelope).toBeUndefined();
  });

  it('keeps fully corroborated fits unchanged without an opposite gun', () => {
    expect(pairedArmFit(right, right, new Map(), [], [[]]).axis).toBe(
      right.axis,
    );
    const plain = { ...left, axis: undefined };
    expect(pairedArmFit(plain, plain, new Map(), [], [[]]).envelope).toEqual(
      pairedEnvelope(plain, plain),
    );
  });

  it('requires the same arm loadout and an independently verified peer', () => {
    const pairs = new Map([
      [coarse, right],
      [left, left],
    ]);
    for (const weapons of [
      guns.slice(0, 1),
      [guns[0], { ...guns[1], style: 'laser.s2' as const }],
      [guns[0], { ...guns[1], isRearMounted: true }],
      loadout,
    ])
      expect(
        pairedArmFit(coarse, right, pairs, weapons, [weapons]).axis,
      ).toBeUndefined();
    for (const other of [
      shaft(-11, 0.07, 2, 1.62),
      { ...left, axis: undefined },
      { ...left, kind: 'trim' as const },
      { ...left, openings: 6 },
      { ...left, rear: true },
    ]) {
      const map = new Map([
        [coarse, right],
        [other, other],
      ]);
      expect(
        pairedArmFit(coarse, right, map, guns, [guns]).axis,
      ).toBeUndefined();
    }
  });

  it('keeps the existing mount when a sibling design needs a shared bracket on this arm', () => {
    const pairs = new Map([
      [coarse, right],
      [left, left],
    ]);
    const shared = pairedArmFit(coarse, right, pairs, guns, [guns, loadout]);
    expect(shared.axis).toBeUndefined();
    expect(shared.envelope).toBeUndefined();
    expect(shared.sharedMuzzle).toEqual({
      width: right.axis!.width,
      height: right.axis!.height,
      tip: right.axis!.frame.origin,
    });
    const rear = [guns[1], { ...guns[1], isRearMounted: true }];
    expect(pairedArmFit(coarse, right, pairs, guns, [guns, rear]).axis).toBe(
      right.axis,
    );
  });

  it('does not smooth over an offset tip, conflicting direction or a changed removal', () => {
    const a = coarse.axis!;
    const shifted = { ...a.frame, origin: applyFrame(a.frame, [0.36, 0, 0]) };
    const rotated = { ...a.frame, forward: IDENTITY_FRAME.forward };
    for (const board of [
      { ...coarse, axis: { ...a, frame: shifted } },
      { ...coarse, axis: { ...a, frame: rotated } },
      { ...coarse, axis: { ...a, width: 1.45 } },
      { ...coarse, axis: undefined, supportAxis: a },
      { ...coarse, axis: undefined },
      { ...coarse, center: right.center },
      { ...coarse, center: [17.55, 4.24, 24] as FrameVec3 },
      { ...coarse, reach: coarse.reach! - 0.56 },
      shorter(right, 1.2),
      { ...coarse, kind: 'trim' as const },
      { ...coarse, openings: 6 },
    ]) {
      const fit = pairedArmFit(
        board,
        right,
        new Map([
          [board, right],
          [left, left],
        ]),
        guns,
        [guns],
      );
      expect(fit.axis).toBeUndefined();
      expect(fit.envelope).toBeUndefined();
    }
  });

  const a = shaft(-10, -0.08, 2, 2, 3.45);
  const b = shaft(10, 0.08, 2, 2, 3.45);
  const lowA = shorter(a),
    lowB = shorter(b);
  const c = shaft(-17, 0, 5, 1.59, 3.45);
  const d = shaft(17, 0, 5, 1.59, 3.45);
  const lowC = shorter(c);
  const lowD: IRemoval = {
    ...shorter(d),
    height: 1.47,
    axis: undefined,
    center: [17, 5.24, 23.94],
  };
  const paired = new Map([
    [lowA, a],
    [lowD, d],
    [lowB, b],
    [lowC, c],
  ]);

  it('pairs mirrored shafts by their observed geometry regardless of list order', () => {
    expect(pairedArmFit(lowA, a, paired, loadout, [loadout]).axis).toBe(a.axis);
    expect(pairedArmFit(lowB, b, paired, loadout, [loadout]).axis).toBe(b.axis);
    expect(pairedArmFit(lowC, c, paired, loadout, [loadout]).envelope).toEqual(
      pairedEnvelope(lowC, c),
    );
  });

  it('matches straight mirrored sleeves without inventing a missing board axis', () => {
    expect(pairedEnvelope(lowD, d)).toBeUndefined();
    const fit = pairedArmFit(lowD, d, paired, loadout, [loadout]);
    expect(fit.axis).toBeUndefined();
    expect(fit.envelope).toEqual({ width: 1.59, height: 1.59, reach: 3.45 });
  });

  it('uses the matched shaft instead of the wider collar and keeps each backing depth', () => {
    const peer = shorter(d, 0.1);
    const sleeve = { ...c, width: 2, height: 2 };
    const reduced = { ...lowC, width: 2, height: 2 };
    const pairs = new Map(paired);
    pairs.delete(lowD);
    pairs.delete(lowC);
    pairs.set(peer, d);
    pairs.set(reduced, sleeve);
    expect(pairedBarrel(reduced, sleeve)).toBeUndefined();
    expect(pairedEnvelope(reduced, sleeve)).toMatchObject({
      width: 2,
      height: 2,
    });
    expect(pairedBarrel(peer, d)).toBe(d.axis);
    const fit = pairedArmFit(reduced, sleeve, pairs, loadout, [loadout]);
    expect(fit.axis).toBe(c.axis);
    expect(fit.envelope).toBeUndefined();
    expect(fit).toMatchObject({
      boardAxis: {
        ...c.axis,
        reach: expect.closeTo(lowC.axis!.reach, 10),
      },
    });
  });

  it('keeps an estimate when the opposite gun also needs correction or the bracket is shared', () => {
    const ordinary = pairedEnvelope(lowC, c);
    const pairs = new Map(paired);
    pairs.delete(lowD);
    const mirrored = new Map(pairs).set(shorter(d), d);
    const confirmed = new Map(pairs).set(shorter(d, 0.1), d);
    for (const fit of [
      pairedArmFit(lowC, c, mirrored, loadout, [loadout]),
      pairedArmFit(lowC, c, pairs, loadout, [loadout]),
      pairedArmFit(lowC, c, confirmed, loadout, [
        loadout,
        [...loadout, guns[0]],
      ]),
      pairedArmFit(
        lowC,
        c,
        new Map([
          [lowC, c],
          [d, d],
        ]),
        guns,
        [guns],
      ),
    ]) {
      expect(fit.envelope).toEqual(ordinary);
      expect(fit.axis).toBeUndefined();
      expect(fit).not.toHaveProperty('boardAxis');
    }
  });

  it('refuses ambiguous or unmatched twins and conflicting simplifications', () => {
    for (const opposite of [
      { ...c, center: [-16.1, 5, 24] as FrameVec3 },
      shaft(-17, 0.03, 5, 1.59, 3.45),
      shaft(-17, 0, 5, 1.59, 3.62),
      { ...c, axis: undefined },
    ]) {
      const pairs = new Map(paired).set(lowC, opposite);
      expect(
        pairedArmFit(lowD, d, pairs, loadout, [loadout]).envelope,
      ).toBeUndefined();
    }
    // Both reflected choices could individually pass the collar check.
    // The first match must never win just because it came first.
    const ambiguous = new Map(paired);
    ambiguous.delete(lowA);
    ambiguous.set({ ...lowC }, { ...c });
    expect(
      pairedArmFit(lowD, d, ambiguous, loadout, [loadout]).envelope,
    ).toBeUndefined();
    const duplicate = new Map(paired).set(lowB, { ...d });
    expect(
      pairedArmFit(lowD, d, duplicate, loadout, [loadout]).envelope,
    ).toBeUndefined();
    const wrong = new Map(paired).set(lowA, shaft(-10.8, -0.08, 2, 2, 3.45));
    expect(
      pairedArmFit(lowB, b, wrong, loadout, [loadout]).axis,
    ).toBeUndefined();
    const unsupported = new Map(paired);
    unsupported.delete(lowC);
    unsupported.set({ ...lowC, axis: undefined }, c);
    expect(
      pairedArmFit(lowD, d, unsupported, loadout, [loadout]).envelope,
    ).toBeUndefined();
  });
});

describe('preserving the shared bracket under a single-gun size estimate', () => {
  const seat: ISeatHardpoint = {
    id: 'ra-front',
    group: MechPartGroup.Upper,
    location: L.RIGHT_ARM,
    section: SectionId.RIGHT_HAND,
    facing: HardpointFacing.FRONT,
    anchor: {
      kind: HardpointAnchorKind.SEAT,
      seatId: 'ra-front',
      rest: {
        ...IDENTITY_FRAME,
        scale: 1.3,
        origin: [17.1, 4.35 - 1.3 * HEEL_INSET, 24.36],
      },
    },
  };
  const table: GalleryTable = {
    version: 1,
    chassisId: 'artist',
    source: ChassisSource.GALLERY_CANDIDATE,
    configuration: MechConfiguration.BIPED,
    sections: [seat.section],
    hardpoints: [seat],
    joints: [],
  };
  const state = { table, moved: [], issues: [[], []], sectionIssues: [] };
  const weapon = {
    instanceId: 'ppc',
    location: L.RIGHT_ARM,
    name: 'ER PPC',
    equipmentId: 'er-ppc',
  };
  const rows = [
    [weapon],
    [
      weapon,
      {
        ...weapon,
        instanceId: 'laser',
        name: 'Medium Laser',
        equipmentId: 'medium-laser',
      },
    ],
  ];
  const { width, height, frame } = right.axis!;
  const root: IRemoval = {
    ...right,
    axis: undefined,
    sharedMuzzle: { width, height, tip: frame.origin },
  };
  const search = {
    paired: [root],
    samples: () => [],
    alternatives: () => [],
    placements: () => [
      {
        instanceId: weapon.instanceId,
        hardpointId: seat.id,
        style: 'ppc.er.s2' as const,
        section: seat.section,
      },
    ],
  };
  const ok = { checkLoadout: () => [], checkSections: () => [] };
  it('preserves the exact registered pose and muzzle depth without claiming the angled bore', () => {
    const result = refineSocketContacts(state, rows, ok, search);
    const [fitted] = result.table.hardpoints;
    expect(fitted.anchor).toBe(seat.anchor);
    expect(fitted.barrelFit?.estimated).toBe(true);
    expect(fitted.barrelFit!.width * 1.3).toBeCloseTo(width, 8);
    expect(
      applyFrame(fitted.anchor.rest, [0, fitted.barrelFit!.front, 0])[1],
    ).toBeCloseTo(frame.origin[1], 8);
    expect(seat.barrelFit).toBeUndefined();
  });

  it('refuses a shifted muzzle, missing registration or conflict with the other detail level', () => {
    for (const tip of [
      [19.2, 10, 24],
      [17, 10, 25.6],
      [17, 4, 24],
    ] as const) {
      const paired = [{ ...root, sharedMuzzle: { width, height, tip } }];
      expect(refineSocketContacts(state, rows, ok, { ...search, paired })).toBe(
        state,
      );
    }
    for (const change of [
      { placements: () => [] },
      { reference: [seat] },
      {
        reference: [
          {
            ...seat,
            barrelFit: {
              estimated: true as const,
              width: 0.2,
              height: 0.2,
              front: 1,
            },
          },
        ],
      },
    ])
      expect(
        refineSocketContacts(state, rows, ok, { ...search, ...change }),
      ).toBe(state);
  });

  it('leaves the prior hardware alone when the shared loadout or a damage case regresses', () => {
    for (const change of [
      {
        checkLoadout: (row: Loadout) =>
          row.length === 2 ? ['blocked:ra-front[1]'] : [],
      },
      { checkSections: () => ['cut-support:right-forearm@ra-front'] },
    ])
      expect(
        refineSocketContacts(state, rows, { ...ok, ...change }, search),
      ).toBe(state);
  });
});
