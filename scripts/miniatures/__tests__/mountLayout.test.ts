/**
 * The launcher layout rule. The owner's five examples (18 December 2026) are
 * fixed vectors named as his. Every other expectation is a proposal, kept in
 * its own group so it can change without contradicting him.
 * @spec openspec/changes/roll-out-prepared-weapon-mounts/specs/unit-sprite-system/spec.md
 */
import { LEVELS } from '../mounts/geometry';
import { MODULE_STYLES, type ModuleStyle } from '../mounts/weapons';
import {
  BodyRegion,
  GridPattern,
  isLauncherStyle,
  launcherOpenings,
  LayoutBasis,
  LayoutDirection,
  resolveLauncherLayout,
  RoomDimension,
  SurfaceKind,
  type ILauncherLayout,
  type ILayoutRequest,
  type LayoutResult,
  type MountSurface,
} from '../mounts/weapons/layout';

const PITCH = 1;
const RIM = 0.2;
const LENGTH = 6;

/** An outer shin: room for six tubes down and two and a half out. */
const SHIN: MountSurface = {
  kind: SurfaceKind.Side,
  region: BodyRegion.Leg,
  down: 6.5,
  reach: 8,
  standOff: 2.5,
};
/** A torso front panel, wider than tall. */
const CHEST: MountSurface = {
  kind: SurfaceKind.Face,
  region: BodyRegion.Torso,
  across: 6,
  down: 4,
  standOff: 8,
  recess: 0,
};

function ask(
  style: ModuleStyle,
  surface: MountSurface,
  pitch = PITCH,
): ILayoutRequest {
  return { style, surface, pitch, rim: RIM, length: LENGTH };
}

function fitted(result: LayoutResult): ILauncherLayout {
  if (!result.fits)
    throw Error(`expected a layout, got no fit on ${result.limit}`);
  return result;
}

/** Columns and rows in the owner's words: count, and which way they run. */
function grid(result: LayoutResult) {
  const l = fitted(result);
  return {
    columns: [l.columns.count, l.columns.along],
    rows: [l.rows.count, l.rows.along],
  };
}

describe("the owner's five examples (2026-12-18)", () => {
  it('on a leg an SRM 2 is one column of two', () => {
    const r = resolveLauncherLayout(ask('missile.srm.s1.r2', SHIN));
    expect(grid(r)).toEqual({
      columns: [1, LayoutDirection.Outward],
      rows: [2, LayoutDirection.Down],
    });
    expect(fitted(r).basis).toBe(LayoutBasis.Owner);
    expect(fitted(r).pattern).toBe(GridPattern.Full);
  });

  it('on a leg an SRM 4 is two by two', () => {
    const r = resolveLauncherLayout(ask('missile.srm.s1.r4', SHIN));
    expect(grid(r)).toEqual({
      columns: [2, LayoutDirection.Outward],
      rows: [2, LayoutDirection.Down],
    });
    expect(fitted(r).basis).toBe(LayoutBasis.Owner);
  });

  it('on a leg an SRM 6 is two columns out by three rows down', () => {
    const r = resolveLauncherLayout(ask('missile.srm.s1.r6', SHIN));
    expect(grid(r)).toEqual({
      columns: [2, LayoutDirection.Outward],
      rows: [3, LayoutDirection.Down],
    });
    expect(fitted(r).basis).toBe(LayoutBasis.Owner);
  });

  it('an LRM 5 on a foot or leg is one column of five', () => {
    const r = resolveLauncherLayout(ask('missile.lrm.s1.r5', SHIN));
    expect(grid(r)).toEqual({
      columns: [1, LayoutDirection.Outward],
      rows: [5, LayoutDirection.Down],
    });
    expect(fitted(r).basis).toBe(LayoutBasis.Owner);
  });

  it('an LRM 5 on a torso is one flat row of five', () => {
    const r = resolveLauncherLayout(ask('missile.lrm.s1.r5', CHEST));
    expect(grid(r)).toEqual({
      columns: [5, LayoutDirection.Across],
      rows: [1, LayoutDirection.Down],
    });
    expect(fitted(r).basis).toBe(LayoutBasis.Owner);
  });

  it('every launcher on a leg grows out and down from one fixed spot', () => {
    // The bearing point is the top inner edge: the inner face sits on the
    // armour and the top edge at the spot, whatever the rating.
    for (const style of [
      'missile.srm.s1.r2',
      'missile.srm.s1.r4',
      'missile.srm.s1.r6',
      'missile.lrm.s1.r5',
    ] as const) {
      const l = fitted(resolveLauncherLayout(ask(style, SHIN)));
      expect(l.bearing.outward).toBeCloseTo(-l.extent.outward / 2, 9);
      expect(l.bearing.down).toBeCloseTo(-l.extent.down / 2, 9);
      // Mid-length along the bore, which runs across a side mount.
      expect(l.bearing.across).toBe(0);
      expect(l.boreAxis).toBe(LayoutDirection.Across);
      expect(l.standOff).toBeCloseTo(l.extent.outward, 9);
    }
    const srm2 = fitted(resolveLauncherLayout(ask('missile.srm.s1.r2', SHIN)));
    // Half a tube (plus the rim) out and one tube (plus the rim) down.
    expect(-srm2.bearing.outward).toBeCloseTo(0.5 * PITCH + RIM, 9);
    expect(-srm2.bearing.down).toBeCloseTo(1 * PITCH + RIM, 9);
  });

  it('an example that does not fit is reported, never turned', () => {
    const narrowChest: MountSurface = { ...CHEST, across: 3, down: 6 };
    const r = resolveLauncherLayout(ask('missile.lrm.s1.r5', narrowChest));
    expect(r.fits).toBe(false);
    if (r.fits) return;
    expect(r.basis).toBe(LayoutBasis.Owner);
    expect([r.wanted.columns, r.wanted.rows]).toEqual([
      { count: 5, along: LayoutDirection.Across },
      { count: 1, along: LayoutDirection.Down },
    ]);
    expect(r.limit).toBe(RoomDimension.Across);
    expect(r.need).toBeCloseTo(5 * PITCH + 2 * RIM, 9);
    expect(r.have).toBe(3);
    // The turned layout is offered for the owner to see, not chosen.
    expect(grid(r.alternative!)).toEqual({
      columns: [1, LayoutDirection.Across],
      rows: [5, LayoutDirection.Down],
    });
    expect(r.alternative!.basis).toBe(LayoutBasis.Proposal);
  });
});

describe('proposal: extensions of the rule the owner did not state', () => {
  const at = (style: ModuleStyle, surface: MountSurface = SHIN) =>
    resolveLauncherLayout(ask(style, surface));

  it('Streak packs follow the SRM and LRM examples', () => {
    for (const [streak, plain] of [
      ['streak.srm.s1.r2', 'missile.srm.s1.r2'],
      ['streak.srm.s1.r4', 'missile.srm.s1.r4'],
      ['streak.srm.s1.r6', 'missile.srm.s1.r6'],
      ['streak.lrm.s1.r5', 'missile.lrm.s1.r5'],
    ] as const) {
      expect(grid(at(streak))).toEqual(grid(at(plain)));
      expect(grid(at(streak, CHEST))).toEqual(grid(at(plain, CHEST)));
      expect(fitted(at(streak)).basis).toBe(LayoutBasis.Proposal);
    }
  });

  it('other counts take their most compact full rectangle, thin side out', () => {
    const tall: MountSurface = { ...SHIN, down: 12, standOff: 4 };
    expect(grid(at('missile.mml.s1.r3', tall))).toEqual({
      columns: [1, LayoutDirection.Outward],
      rows: [3, LayoutDirection.Down],
    });
    expect(grid(at('missile.lrm.s2.r10', tall))).toEqual({
      columns: [2, LayoutDirection.Outward],
      rows: [5, LayoutDirection.Down],
    });
    expect(grid(at('missile.atm.s2.r9', tall))).toEqual({
      columns: [3, LayoutDirection.Outward],
      rows: [3, LayoutDirection.Down],
    });
    expect(grid(at('missile.atm.s2.r12', tall))).toEqual({
      columns: [3, LayoutDirection.Outward],
      rows: [4, LayoutDirection.Down],
    });
  });

  it('no column ceiling: the seat says how proud a launcher may stand', () => {
    const three: MountSurface = { ...SHIN, down: 9, standOff: 3.5 };
    expect(grid(at('missile.lrm.s2.r15', three))).toEqual({
      columns: [3, LayoutDirection.Outward],
      rows: [5, LayoutDirection.Down],
    });
    // Room for two tubes out: the thinner pack, its outer column one short
    // and centred, so the column on the armour stays full.
    const two: MountSurface = { ...SHIN, down: 9, standOff: 2.5 };
    const l = fitted(at('missile.lrm.s2.r15', two));
    expect(grid(l)).toEqual({
      columns: [2, LayoutDirection.Outward],
      rows: [8, LayoutDirection.Down],
    });
    expect(l.pattern).toBe(GridPattern.CentredShortLine);
    expect(l.shortLine).toBe(7);
    const outer = l.centres.filter((c) => c.outward > 0).map((c) => c.down);
    expect(outer).toHaveLength(7);
    expect(Math.min(...outer)).toBeCloseTo(-Math.max(...outer), 9);
  });

  it('a centred short row is used only when no full rectangle fits', () => {
    const squat: MountSurface = { ...CHEST, across: 3.6, down: 2.6 };
    const l = fitted(at('missile.mml.s1.r5', squat));
    expect(grid(l)).toEqual({
      columns: [3, LayoutDirection.Across],
      rows: [2, LayoutDirection.Down],
    });
    expect(l.pattern).toBe(GridPattern.CentredShortLine);
    expect(l.shortLine).toBe(2);
    // With room, the same launcher is one flat row.
    expect(fitted(at('missile.mml.s1.r5', CHEST)).pattern).toBe(
      GridPattern.Full,
    );
  });

  it('seven is one line where it fits, otherwise four over three', () => {
    const wide: MountSurface = { ...CHEST, across: 8 };
    expect(grid(at('missile.mml.s2.r7', wide))).toEqual({
      columns: [7, LayoutDirection.Across],
      rows: [1, LayoutDirection.Down],
    });
    const l = fitted(at('missile.mml.s2.r7', CHEST));
    expect(grid(l)).toEqual({
      columns: [4, LayoutDirection.Across],
      rows: [2, LayoutDirection.Down],
    });
    expect(l.shortLine).toBe(3);
  });

  it("a face lays the grid's long side along the panel's long side", () => {
    expect(grid(at('missile.srm.s1.r6', CHEST))).toEqual({
      columns: [3, LayoutDirection.Across],
      rows: [2, LayoutDirection.Down],
    });
    const shinFront: MountSurface = {
      kind: SurfaceKind.Face,
      region: BodyRegion.Leg,
      across: 2.5,
      down: 7,
      standOff: 8,
      recess: 0,
    };
    expect(grid(at('missile.srm.s1.r6', shinFront))).toEqual({
      columns: [2, LayoutDirection.Across],
      rows: [3, LayoutDirection.Down],
    });
    // A face mount stands off by its length less any recess.
    const sunk = fitted(at('missile.srm.s1.r6', { ...CHEST, recess: 2 }));
    expect(sunk.standOff).toBeCloseTo(LENGTH - 2, 9);
  });

  it('keeps the compact shape while it fits, as the SRM 4 example does', () => {
    // A single column of four would stand off less, but the owner's own SRM 4
    // is two by two, so a fitting compact shape is turned, not reshaped.
    const l = fitted(at('streak.srm.s1.r4'));
    expect(grid(l)).toEqual({
      columns: [2, LayoutDirection.Outward],
      rows: [2, LayoutDirection.Down],
    });
    expect(l.compact).toBe(true);
    // With room for one tube out, it becomes the thinner column.
    const thin = fitted(at('streak.srm.s1.r4', { ...SHIN, standOff: 1.5 }));
    expect(grid(thin)).toEqual({
      columns: [1, LayoutDirection.Outward],
      rows: [4, LayoutDirection.Down],
    });
    expect(thin.compact).toBe(false);
  });

  it('a deck spreads the launcher across with the fewest rows up', () => {
    const deck: MountSurface = {
      kind: SurfaceKind.TopOrUnder,
      region: BodyRegion.Torso,
      across: 6,
      reach: 8,
      standOff: 2.5,
    };
    expect(grid(at('missile.lrm.s1.r5', deck))).toEqual({
      columns: [5, LayoutDirection.Across],
      rows: [1, LayoutDirection.Outward],
    });
    expect(grid(at('missile.srm.s1.r6', deck))).toEqual({
      columns: [3, LayoutDirection.Across],
      rows: [2, LayoutDirection.Outward],
    });
  });

  it('rocket packs: five abreast on a face, standing tall on a flank', () => {
    const wide: MountSurface = { ...CHEST, across: 6, down: 4 };
    expect(grid(at('rocket.s2.r10', wide))).toEqual({
      columns: [5, LayoutDirection.Across],
      rows: [2, LayoutDirection.Down],
    });
    expect(grid(at('rocket.s2.r10'))).toEqual({
      columns: [2, LayoutDirection.Outward],
      rows: [5, LayoutDirection.Down],
    });
  });

  it('single-round launchers always have one opening', () => {
    for (const style of [
      'missile.thunderbolt.s1.r5',
      'missile.thunderbolt.s2.r10',
      'missile.thunderbolt.s2.r15',
      'missile.thunderbolt.s3.r20',
      'missile.narc.s1',
      'rocket.grenade.s1',
    ] as const) {
      expect(launcherOpenings(style)).toBe(1);
      for (const surface of [SHIN, CHEST]) {
        const l = fitted(at(style, surface));
        expect([l.columns.count, l.rows.count]).toEqual([1, 1]);
        expect(l.centres).toHaveLength(1);
      }
    }
  });

  it('an end mount fills the limb section and grows along the bore', () => {
    const forearm: MountSurface = {
      kind: SurfaceKind.End,
      region: BodyRegion.Arm,
      across: 2.6,
      down: 3.6,
      reach: 8,
      overhang: 0.2,
    };
    const l = fitted(at('missile.srm.s1.r6', forearm));
    expect(grid(l)).toEqual({
      columns: [2, LayoutDirection.Across],
      rows: [3, LayoutDirection.Down],
    });
    expect(l.boreAxis).toBe(LayoutDirection.Outward);
    expect(l.bearing.outward).toBeCloseTo(-LENGTH / 2, 9);
    expect(l.standOff).toBe(0);
  });
});

describe('does not fit', () => {
  it('a panel too narrow names the across dimension', () => {
    const r = resolveLauncherLayout(
      ask('missile.srm.s1.r2', { ...CHEST, across: 1 }),
    );
    expect(r.fits).toBe(false);
    if (!r.fits) {
      expect(r.limit).toBe(RoomDimension.Across);
      expect(r.alternative).toBeUndefined();
    }
  });

  it('a shin too short names the down dimension', () => {
    const r = resolveLauncherLayout(
      ask('missile.srm.s1.r6', { ...SHIN, down: 2 }),
    );
    expect(r.fits).toBe(false);
    if (!r.fits) {
      expect(r.limit).toBe(RoomDimension.Down);
      expect(r.need).toBeCloseTo(3 * PITCH + 2 * RIM, 9);
      expect(r.have).toBe(2);
    }
  });

  it('a seat with no room to stand off names the stand-off', () => {
    const r = resolveLauncherLayout(
      ask('missile.srm.s1.r2', { ...SHIN, standOff: 0.5 }),
    );
    expect(r.fits).toBe(false);
    if (!r.fits) expect(r.limit).toBe(RoomDimension.StandOff);
  });

  it('a launcher longer than the surface names the reach', () => {
    const r = resolveLauncherLayout(
      ask('missile.srm.s1.r2', { ...SHIN, reach: 4 }),
    );
    expect(r.fits).toBe(false);
    if (!r.fits) expect(r.limit).toBe(RoomDimension.Reach);
  });

  it('every misfit says why in words', () => {
    const r = resolveLauncherLayout(
      ask('missile.lrm.s3.r20', { ...SHIN, down: 3, standOff: 1 }),
    );
    expect(r.fits).toBe(false);
    if (!r.fits) expect(r.reason).toMatch(/does not fit/);
  });

  it('refuses a weapon that is not a launcher and nonsense room', () => {
    expect(isLauncherStyle('laser.s1')).toBe(false);
    expect(() =>
      resolveLauncherLayout(ask('laser.s1' as ModuleStyle, SHIN)),
    ).toThrow(/not a launcher/);
    expect(() =>
      resolveLauncherLayout(ask('missile.srm.s1.r2', SHIN, 0)),
    ).toThrow(/pitch/);
    expect(() =>
      resolveLauncherLayout(
        ask('missile.srm.s1.r2', { ...SHIN, down: Number.NaN }),
      ),
    ).toThrow(/down/);
  });
});

describe('symmetry and determinism', () => {
  const launchers = MODULE_STYLES.filter(isLauncherStyle);

  it('covers every registered launcher style', () => {
    expect(launchers.length).toBeGreaterThan(40);
    for (const style of launchers)
      expect(launcherOpenings(style)).toBeGreaterThan(0);
  });

  it('left and right seats resolve to mirror images', () => {
    // The surface frame has no handedness: a right seat takes the left seat's
    // layout mirrored across the body's mid-plane. That is exact only if every
    // layout is symmetric across its mid-line, short lines included, and if
    // the bearing point sits on that mid-line.
    const deck: MountSurface = {
      kind: SurfaceKind.TopOrUnder,
      region: BodyRegion.Torso,
      across: 9,
      reach: 12,
      standOff: 3,
    };
    const key = (c: { across: number; down: number; outward: number }) =>
      [c.across, c.down, c.outward].map((v) => (v + 0).toFixed(9)).join();
    let checked = 0;
    for (const surface of [SHIN, CHEST, deck])
      for (const style of launchers) {
        const left = resolveLauncherLayout(ask(style, surface));
        if (!left.fits) continue;
        checked++;
        const mirror = left.centres.map((c) =>
          key({ ...c, across: -c.across }),
        );
        expect(mirror.sort()).toEqual(left.centres.map(key).sort());
        expect(left.bearing.across).toBe(0);
      }
    expect(checked).toBeGreaterThan(60);
  });

  it('a short line is centred along its line', () => {
    const l = fitted(
      resolveLauncherLayout(
        ask('missile.mml.s1.r5', { ...CHEST, across: 3.6, down: 2.6 }),
      ),
    );
    const bottom = l.centres.filter((c) => c.down > 0).map((c) => c.across);
    expect(bottom).toHaveLength(2);
    expect(bottom[0]).toBeCloseTo(-bottom[1], 9);
  });

  it('does not depend on argument order or on the detail level asking', () => {
    const forward = ask('missile.srm.s1.r6', SHIN);
    const reversed = Object.fromEntries(
      Object.entries({
        ...forward,
        surface: Object.fromEntries(Object.entries(SHIN).reverse()),
      }).reverse(),
    ) as unknown as ILayoutRequest;
    const base = resolveLauncherLayout(forward);
    expect(resolveLauncherLayout(reversed)).toEqual(base);
    for (const level of LEVELS) {
      const fromLevel = { ...forward, level };
      expect(resolveLauncherLayout(fromLevel)).toEqual(base);
    }
    expect(resolveLauncherLayout(forward)).toEqual(base);
    expect(Object.isFrozen(base)).toBe(true);
  });
});
