import type { ModuleStyle } from '@/components/gameplay/miniatureAssets/weapons';
/**
 * A barrel's length which would cover the muzzle is left out, and no length
 * moves a gun.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type {
  IBarrelFit,
  ISeatHardpoint,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import type { IMiniatureMount } from '@/components/gameplay/miniatureWorkshop/loadout/types';

import { placedSizing } from '@/components/gameplay/miniatureAssets/loadoutSizing';
import { artistReach } from '@/components/gameplay/miniatureAssets/weaponSize';
import { IDENTITY_FRAME } from '@/components/gameplay/miniatureHierarchy/frames';
import {
  ChassisSource,
  HardpointAnchorKind,
  HardpointFacing,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration } from '@/types/unit/BattleMechInterfaces';

import type { GalleryTable, ISeatFit, Loadout } from '../gallery/refine';
import type { ISupportVerifier } from '../gallery/refineSupport';

import { settleLengths, tableLengths } from '../gallery/coveredLengths';
import { refineSeats } from '../gallery/refine';

const STYLE = 'laser.s2';
const TABLE = 6;
const PLACES = {
  ct: [L.CENTER_TORSO, S.CENTER_TORSO, 0],
  la: [L.LEFT_ARM, S.LEFT_FOREARM, -10],
  ra: [L.RIGHT_ARM, S.RIGHT_FOREARM, 10],
} as const;
type Place = keyof typeof PLACES;

function seat(id: Place, barrelFit?: IBarrelFit): ISeatHardpoint {
  const [location, section, x] = PLACES[id];
  return {
    id,
    section,
    location,
    facing: HardpointFacing.FRONT,
    group: G.Upper,
    anchor: {
      kind: HardpointAnchorKind.SEAT,
      seatId: id,
      rest: { ...IDENTITY_FRAME, origin: [x, 0, 0] },
    },
    ...(barrelFit ? { barrelFit } : {}),
  };
}
const measured = (front: number): IBarrelFit => ({
  width: 1,
  height: 1,
  front,
});
const estimated = (front: number): IBarrelFit => ({
  ...measured(front),
  estimated: true,
});

const table = (...hardpoints: ISeatHardpoint[]): GalleryTable => ({
  version: 1,
  chassisId: 'fixture',
  source: ChassisSource.GALLERY_CANDIDATE,
  configuration: MechConfiguration.BIPED,
  sections: Object.values(S),
  joints: [],
  hardpoints,
});
const armed = (style: ModuleStyle, ...places: Place[]): IMiniatureMount[] =>
  places.map((id) => ({
    instanceId: id,
    equipmentId: style,
    name: style,
    location: PLACES[id][0],
  }));
const guns = (...places: Place[]) => armed(STYLE, ...places);
const placements = (_table: GalleryTable, row: Loadout) =>
  row.map((m) => ({
    hardpointId: m.instanceId,
    style: m.equipmentId as ModuleStyle,
  }));

/** The length of every gun of a row, by seat. */
function lengths(row: Loadout, t: GalleryTable): Record<string, number> {
  const placed = placements(t, row);
  const sizing = placedSizing(t.hardpoints, placed, { tonnage: 55 });
  return Object.fromEntries(
    t.hardpoints
      .filter((s) => placed.some((p) => p.hardpointId === s.id))
      .map((s) => [
        s.id,
        sizing(s).twinReach ?? artistReach(s, STYLE) ?? TABLE,
      ]),
  );
}

type Fault = (
  length: number,
  seat: ISeatHardpoint,
  drawn: Readonly<Record<string, number>>,
) => string | undefined;
/** Armour up to a height in front of a seat covers every shorter gun, as
 * long as the seat is at its first place. */
const ridge =
  (height: number): Fault =>
  (length, { id, anchor }) =>
    length <= height && anchor.rest.origin[0] === PLACES[id as Place][2]
      ? `blocked:${id}[0]`
      : undefined;
/** The seats which pass over no length. */
const uncovered = ({ hardpoints }: GalleryTable) =>
  hardpoints.filter((s) => !s.coveredLengths).map((s) => s.id);

const verifier = (
  faults: Partial<Record<Place, Fault>>,
  sections = uncovered,
) => ({
  checkLoadout: (row: Loadout, t: GalleryTable) => {
    const drawn = lengths(row, t);
    return t.hardpoints.flatMap(
      (s) =>
        (s.id in drawn && faults[s.id as Place]?.(drawn[s.id], s, drawn)) || [],
    );
  },
  checkSections: sections,
});

function settle(
  start: GalleryTable,
  faults: Partial<Record<Place, Fault>>,
  rows: Loadout[],
  studio?: readonly ISeatHardpoint[],
  sections?: (t: GalleryTable) => string[],
  lensless?: readonly Place[],
) {
  const real = verifier(faults, sections);
  const placer = tableLengths(real);
  const placed: ISeatFit = {
    table: start,
    issues: rows.map((row) => placer.checkLoadout(row, start)),
    moved: [],
  };
  const got = settleLengths(
    { ...placed, sectionIssues: ['placed'] },
    rows,
    real,
    {
      placements,
      sizing: { tonnage: 55 },
      studio,
      lensless,
    },
  );
  const seatAt = (id: Place) => got.table.hardpoints.find((s) => s.id === id)!;
  const at = (id: Place) => seatAt(id).coveredLengths;
  const lensAt = (id: Place) => seatAt(id).lensLengths;
  return {
    ...got,
    at,
    lensAt,
    drawn: rows.map((row) => lengths(row, got.table)),
  };
}

describe('the length of a barrel where it covers the muzzle', () => {
  const chest = () =>
    table(seat('ct'), seat('la', measured(1.5)), seat('ra', measured(3)));
  const all = [guns('ct', 'la', 'ra')];

  it('is passed over for the next twin which shows it', () => {
    const got = settle(chest(), { ct: ridge(2) }, all);
    expect(got.at('ct')).toEqual(['la']);
    expect(got.drawn).toEqual([{ ct: 3, la: 1.5, ra: 3 }]);
    expect(got.issues).toEqual([[]]);
  });

  // As on the Tenshi, whose two arm stubs differ by half a percent.
  it('is passed over together with every barrel of the same length', () => {
    const start = table(
      seat('ct'),
      seat('la', measured(1.5)),
      seat('ra', measured(1.51)),
    );
    const got = settle(start, { ct: ridge(1.505) }, all);
    expect(got.at('ct')).toEqual(['la', 'ra']);
    expect(got.drawn[0].ct).toBe(TABLE);
  });

  it('ends at the length of the table when no twin shows it', () => {
    const got = settle(chest(), { ct: ridge(4) }, all);
    expect(got.at('ct')).toEqual(['la', 'ra']);
    expect(got.drawn[0].ct).toBe(TABLE);
  });

  it('is left out for an estimate which ends inside a hand', () => {
    const got = settle(table(seat('la', estimated(1.5))), { la: ridge(2) }, [
      guns('la'),
    ]);
    expect(got.at('la')).toEqual(['la']);
    expect(got.drawn).toEqual([{ la: TABLE }]);
    // The sections are checked again on the settled table.
    expect(got.sectionIssues).toEqual([]);
  });

  it('is left out for two estimates which would lead each other', () => {
    const got = settle(
      table(seat('la', estimated(1.5)), seat('ra', estimated(1.8))),
      { la: ridge(2), ra: ridge(2) },
      [guns('la', 'ra')],
    );
    expect(got.drawn).toEqual([{ la: TABLE, ra: TABLE }]);
    expect(got.issues).toEqual([[]]);
  });

  it('stays on a loadout whose own twin shows it', () => {
    const rows = [guns('ct', 'la'), guns('ct', 'ra')];
    const got = settle(chest(), { ct: ridge(2) }, rows);
    expect(got.drawn).toEqual([
      { ct: TABLE, la: 1.5 },
      { ct: 3, ra: 3 },
    ]);
  });

  it.each<[string, GalleryTable, Partial<Record<Place, Fault>>]>([
    ['nothing covers it', chest(), {}],
    ['the table length is covered too', chest(), { ct: ridge(9) }],
    [
      'every other length spoils something',
      chest(),
      {
        ct: (length) =>
          length > 2 ? 'collision:ct[0]/la[0]' : 'blocked:ct[0]',
      },
    ],
    ['the artist measured it', chest(), { la: ridge(2) }],
    [
      'the fault is of another kind',
      chest(),
      { ct: (length) => (length < 2 ? 'floating:ct[0]' : undefined) },
    ],
  ])('stays when %s', (_name, start, faults) => {
    const got = settle(start, faults, all);
    expect(got.table.hardpoints.every((s) => !s.coveredLengths)).toBe(true);
    expect(got.drawn).toEqual([{ ct: 1.5, la: 1.5, ra: 3 }]);
  });

  it('is left out although another loadout covers the muzzle anyway', () => {
    const rows = [guns('ct', 'la'), guns('ct', 'ra')];
    const ct: Fault = (length, _seat, drawn) =>
      length <= 2 || 'ra' in drawn ? 'blocked:ct[0]' : undefined;
    const got = settle(chest(), { ct }, rows);
    expect(got.at('ct')).toEqual(['la']);
    expect(got.issues).toEqual([[], ['blocked:ct[0]']]);
  });

  it.each([undefined, 3])(
    'stays when a neighbour covers the muzzle (recorded length %s)',
    (muzzle) => {
      const start = chest();
      const [ct, ...arms] = start.hardpoints;
      const covered: Fault = (_length, _seat, drawn) =>
        drawn.la < TABLE ? 'blocked:ct[0]' : undefined;
      const got = settle(
        table({ ...ct, muzzle }, seat('la', estimated(1.5)), arms[1]),
        { ct: covered },
        all,
      );
      expect(got.at('ct')).toBeUndefined();
      expect(got.issues).toEqual([['blocked:ct[0]']]);
      expect(got.sectionIssues).toEqual(['ct', 'la', 'ra']);
    },
  );

  it('stays when another length would break a cut', () => {
    const cut = ({ hardpoints }: GalleryTable) =>
      hardpoints.some((s) => s.coveredLengths) ? ['cut-support:ct'] : [];
    const got = settle(chest(), { ct: ridge(2) }, all, undefined, cut);
    expect(got.at('ct')).toBeUndefined();
    expect(got.sectionIssues).toEqual([]);
  });

  it('is the same on the board, which follows the studio', () => {
    const studio = settle(chest(), { ct: ridge(2) }, all).table.hardpoints;
    // The board would show even the short one, or cover both.
    for (const height of [0, 9]) {
      const got = settle(chest(), { ct: ridge(height) }, all, studio);
      expect(got.at('ct')).toEqual(['la']);
      expect(got.drawn[0].ct).toBe(3);
    }
    const plain = settle(chest(), { ct: ridge(2) }, all, chest().hardpoints);
    expect(plain.at('ct')).toBeUndefined();
    expect(plain.issues).toEqual([['blocked:ct[0]']]);
  });

  // As on the Tenshi, whose chest laser went 4.4 aside for a stub's length.
  it('never moves a gun out of its place', () => {
    const start = chest();
    const real = verifier({ ct: ridge(2) });
    const aside: ISeatHardpoint = {
      ...seat('ct'),
      anchor: {
        ...seat('ct').anchor,
        rest: { ...IDENTITY_FRAME, origin: [4.4, 0, 0] },
      },
    };
    const x = (check: ISupportVerifier) =>
      refineSeats(start, all, check.checkLoadout, () => [aside]).table
        .hardpoints[0].anchor.rest.origin[0];
    expect(x(real)).toBe(4.4);
    expect(x(tableLengths(real))).toBe(0);
    // The cuts are checked with the table's lengths too.
    expect(real.checkSections(start)).toEqual(['ct', 'la', 'ra']);
    expect(tableLengths(real).checkSections(start)).toEqual([]);
  });

  it('shows the checks the same seat again while the seats are placed', () => {
    const real = verifier({});
    const seen: ISeatHardpoint[] = [];
    const placer = tableLengths({
      ...real,
      checkLoadout: (row, t) => {
        seen.push(...t.hardpoints);
        return real.checkLoadout(row, t);
      },
    });
    const first = chest();
    const [ct, ...arms] = first.hardpoints;
    placer.checkLoadout(all[0], first);
    placer.checkLoadout(all[0], table({ ...ct }, ...arms));
    expect(seen[3]).not.toBe(seen[0]);
    expect(seen[4]).toBe(seen[1]);
    expect(seen[5]).toBe(seen[2]);
    // Another table has other seats to take no length from.
    placer.checkLoadout(all[0], table(arms[0]));
    expect(seen[6].coveredLengths).toEqual([arms[0].id]);
  });

  it('keeps a flush lens while the seats are placed', () => {
    const seen: number[] = [];
    const real = verifier({
      la: (length) => {
        seen.push(length);
        return undefined;
      },
    });
    const lens = { width: 3, height: 3, front: 0.6, estimated: true as const };
    tableLengths(real).checkLoadout(guns('la'), table(seat('la', lens)));
    expect(seen).toEqual([0.6]);
  });
});

describe('the length of a lens', () => {
  const lens: IBarrelFit = { width: 9, height: 9, front: 2 };
  const all = [guns('ct', 'la')];
  const start = () => table(seat('ct'), seat('la', lens));

  it('is taken by a twin it suits', () => {
    const got = settle(start(), {}, all);
    expect(got.at('ct')).toBeUndefined();
    expect(got.drawn).toEqual([{ ct: 2, la: 2 }]);
  });

  it('is left only to the seat and weapon a loadout drew it with', () => {
    const rows = [guns('ct', 'la'), guns('ra')];
    const seats = table(seat('ct'), seat('la', lens), seat('ra'));
    const got = settle(seats, {}, rows);
    expect(got.lensAt('ct')).toEqual({ la: [STYLE] });
    // The arm never met the lens in a loadout, nor does the lens itself.
    expect(got.lensAt('ra')).toBeUndefined();
    expect(got.lensAt('la')).toBeUndefined();
    const { hardpoints } = got.table;
    const [custom] = [guns('la', 'ra')].map((row) => lengths(row, got.table));
    expect(custom).toEqual({ la: 2, ra: TABLE });
    // The board would try another list and follows the studio's.
    const board = settle(seats, {}, [guns('la', 'ra')], hardpoints);
    expect(board.lensAt('ct')).toEqual({ la: [STYLE] });
    expect(board.lensAt('ra')).toBeUndefined();
    expect(board.drawn).toEqual([{ la: 2, ra: TABLE }]);
  });

  it('is left with each lens only to the weapons drawn with that one', () => {
    const rows = [guns('ct', 'la'), armed('pulse.s2', 'ct', 'ra')];
    const seats = table(seat('ct'), seat('la', lens), seat('ra', lens));
    const { lensAt } = settle(seats, {}, rows);
    expect(lensAt('ct')).toEqual({ la: [STYLE], ra: ['pulse.s2'] });
  });

  it('is given back where only the board shows its fault', () => {
    const studio = settle(start(), {}, all).table.hardpoints;
    const on = (ct: Fault, hardpoints = studio) =>
      settle(start(), { ct }, all, hardpoints).lensFaults;
    for (const issue of ['blocked:ct[0]', 'floating:ct[0]'])
      expect(on((length) => (length < 3 ? issue : undefined))).toEqual(['ct']);
    expect(on(() => undefined)).toEqual([]);
    // Neither an old fault nor one of another gun is the lens's.
    expect(on(() => 'floating:ct[0]')).toEqual([]);
    expect(on(() => 'floating:la[0]')).toEqual([]);
    // A barrel's length is no lens's, whatever it brings.
    const barrel = table(seat('ct'), seat('la', measured(1.5)));
    const short: Fault = (n) => (n < 3 ? 'floating:ct[0]' : undefined);
    const got = settle(barrel, { ct: short }, all, barrel.hardpoints);
    expect(got.issues).toEqual([['floating:ct[0]']]);
    expect(got.lensFaults).toEqual([]);
    // Without the lens the gun has the table's length and shows no fault.
    const plain = start().hardpoints;
    expect(on((n) => (n < 3 ? 'blocked:ct[0]' : undefined), plain)).toEqual([]);
  });

  it('is not left to a board seat which the studio does not let take it', () => {
    const [ct, la] = start().hardpoints;
    const settled = table(
      { ...ct, coveredLengths: ['ra'], lensLengths: { la: [STYLE] } },
      la,
    );
    const got = settle(settled, {}, all, start().hardpoints);
    expect(got.lensAt('ct')).toBeUndefined();
    expect(got.at('ct')).toBeUndefined();
    expect(got.drawn).toEqual([{ ct: TABLE, la: 2 }]);
  });

  it('is not tried where the gun would not stand out', () => {
    const flat = { ...lens, front: 0.5 };
    const got = settle(table(seat('ct'), seat('la', flat)), {}, all);
    expect(got.lensAt('ct')).toBeUndefined();
    expect(got.drawn).toEqual([{ ct: TABLE, la: 0.5 }]);
  });

  it.each([
    'floating:ct[0]',
    'collision:ct[0]/la[0]',
    'cross-group:ct',
    'twist:ct@1',
    'blocked:ct[0]',
  ])('is passed over where it brings %s', (issue) => {
    const ct: Fault = (length) => (length < 3 ? issue : undefined);
    const got = settle(start(), { ct }, all);
    expect(got.at('ct')).toEqual(['la']);
    expect(got.lensAt('ct')).toBeUndefined();
    expect(got.drawn).toEqual([{ ct: TABLE, la: 2 }]);
    expect(got.issues).toEqual([[]]);
    // The board shows no fault and follows the studio all the same.
    const board = settle(start(), {}, all, got.table.hardpoints);
    expect(board.at('ct')).toEqual(['la']);
  });

  it('is passed over where its gun was seen to hover', () => {
    const rows = [guns('ct', 'la', 'ra')];
    const seats = table(seat('ct'), seat('la', lens), seat('ra', lens));
    const got = settle(seats, {}, rows, undefined, () => [], ['ct']);
    expect(got.lensAt('ct')).toBeUndefined();
    expect(got.drawn).toEqual([{ ct: TABLE, la: 2, ra: 2 }]);
    // Only a lens: a barrel's length stays.
    const barrel = table(seat('ct'), seat('la', lens), seat('ra', measured(3)));
    const kept = settle(barrel, {}, rows, undefined, () => [], ['ct']);
    expect(kept.drawn[0].ct).toBe(3);
  });

  it('stays where the fault is old', () => {
    const ct: Fault = () => 'floating:ct[0]';
    expect(settle(start(), { ct }, all).at('ct')).toBeUndefined();
  });

  it('stays where the new fault is of another gun', () => {
    const la: Fault = (_length, _seat, drawn) =>
      drawn.ct < 3 ? 'floating:la[0]' : undefined;
    expect(settle(start(), { la }, all).at('ct')).toBeUndefined();
  });

  // A lens keeps its own length, though a longer gun beside it now hits it.
  it("is kept on the gun's own seat when another gun brings the fault", () => {
    const own = { ...lens, estimated: true as const };
    const rows = [guns('ct', 'la')];
    const ct: Fault = (length, _seat, drawn) =>
      length < 3 && drawn.la < TABLE ? 'collision:ct[0]/la[0]' : undefined;
    const got = settle(
      table(seat('ct', own), seat('la', estimated(1.5))),
      { ct },
      rows,
    );
    expect(got.at('ct')).toBeUndefined();
    expect(got.drawn).toEqual([{ ct: 2, la: 1.5 }]);
  });

  it('is no reason to pass over a barrel which brings another fault', () => {
    const rows = [guns('ct', 'la', 'ra')];
    const ct: Fault = (length) => (length < 3 ? 'floating:ct[0]' : undefined);
    const got = settle(
      table(seat('ct'), seat('la', lens), seat('ra', measured(1.5))),
      { ct },
      rows,
    );
    expect(got.at('ct')).toBeUndefined();
    expect(got.drawn[0].ct).toBe(1.5);
  });
});
