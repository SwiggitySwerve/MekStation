/**
 * Plants faults on a plain body to prove that the shared checks of fitted guns
 * see them. They need no model files.
 * @spec docs/miniature-weapon-mounts.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type { ModuleStyle } from '@/components/gameplay/miniatureAssets/weapons';
import type {
  IChassisHardpointTable,
  ISeatHardpoint,
  ISectionCut,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import type { IMiniatureMount } from '@/components/gameplay/miniatureWorkshop/loadout/types';

import { seatHardware } from '@/components/gameplay/miniatureAssets/seatHardware';
import { MountLevel } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import {
  ChassisSource,
  GunSide,
  HardpointAnchorKind,
  HardpointFacing,
  SeatRole,
  SectionCutMode,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration } from '@/types/unit/BattleMechInterfaces';

import { HELD, heldShares } from './bracketContact.test-support';
import { box, surface } from './catapult.test-support';
import { coveredWindows } from './cockpitWindow.test-support';
import { fittedGuns } from './fittedGuns.test-support';
import { customLoadouts, sameArmLoadouts } from './galleryGuns.test-support';
import { jetPaths, type IJet } from './jetPaths.test-support';
import { hiddenMuzzles, hiddenShare } from './muzzleView.test-support';
import { sectionArmor } from './sectionArmor.test-support';

// The drawing itself, which one test replaces by a gun without any part.
jest.mock('@/components/gameplay/miniatureAssets/seatHardware', () => {
  const actual = jest.requireActual<{ seatHardware: typeof seatHardware }>(
    '@/components/gameplay/miniatureAssets/seatHardware',
  );
  return { ...actual, seatHardware: jest.fn(actual.seatHardware) };
});

type Span = readonly [number, number];
const part = (x: Span, y: Span, z: Span, group = G.Upper) =>
  surface(group, box(x, y, z));

/** A body 100 high which faces +y, with one long arm. */
const ARM = part([12, 20], [-6, 2], [40, 60]);
const HAND = part([12, 20], [-6, 2], [34, 39.9]);
const BODY: readonly IMiniatureSurface[] = [
  part([-8, 8], [-5, 5], [0, 44.9], G.Lower),
  part([-10, 10], [-6, 6], [45, 80]),
  part([-4, 4], [-4, 4], [80.1, 100]),
  { ...part([-3, 3], [4.05, 4.2], [88, 94]), material: M.Eye },
  ARM,
  HAND,
];

const cut = (section: S, z: number): ISectionCut => ({
  section,
  group: G.Upper,
  mode: SectionCutMode.REMOVE_SHELLS,
  plane: { point: [0, 0, z], normal: [0, 0, -1] },
  bounds: { lo: [11, -7, 30], hi: [21, 3, 61] },
});

type Place = readonly [number, number, number];
function seat(
  id: string,
  origin: Place,
  more: Partial<ISeatHardpoint> = {},
): ISeatHardpoint {
  return {
    id,
    section: S.RIGHT_FOREARM,
    location: L.RIGHT_ARM,
    facing: HardpointFacing.FRONT,
    group: G.Upper,
    role: SeatRole.PRIMARY,
    anchor: {
      kind: HardpointAnchorKind.SEAT,
      seatId: id,
      rest: { origin, forward: [0, 1, 0], up: [0, 0, 1], scale: 1 },
    },
    ...more,
  };
}

const table = (...hardpoints: ISeatHardpoint[]): IChassisHardpointTable => ({
  version: 1,
  chassisId: 'plain',
  source: ChassisSource.GALLERY_CANDIDATE,
  configuration: MechConfiguration.BIPED,
  sections: [S.CENTER_TORSO, S.RIGHT_FOREARM, S.RIGHT_HAND],
  sectionCuts: [cut(S.RIGHT_FOREARM, 60.5), cut(S.RIGHT_HAND, 39.95)],
  joints: [],
  hardpoints,
});

const laser = (instanceId: string): IMiniatureMount => ({
  instanceId,
  equipmentId: 'medium-laser',
  name: 'Medium Laser',
  weight: 1,
  location: L.RIGHT_ARM,
});
const rack = (instanceId: string): IMiniatureMount => ({
  ...laser(instanceId),
  equipmentId: 'lrm-10',
  name: 'LRM 10',
  weight: 5,
});

const view = (
  seats: readonly ISeatHardpoint[],
  loadouts: readonly {
    readonly id: string;
    readonly loadout: readonly IMiniatureMount[];
  }[] = [{ id: 'stock', loadout: seats.map(({ id }) => laser(id)) }],
  surfaces = BODY,
) => ({
  assetId: 'plain',
  level: MountLevel.Board,
  tonnage: 50,
  table: table(...seats),
  loadouts,
  surfaces,
});

const FREE = seat('free', [16, 1.5, 50]);
const FACE = seat('face', [0, 5, 91]);

describe('the guns of a loadout', () => {
  it('lists the guns of stock and custom loadouts', () => {
    const loadouts = [
      { id: 'stock', loadout: [laser('a')] },
      { id: 'custom rack', loadout: [rack('b')] },
    ];
    const seen = fittedGuns(view([FREE], loadouts)).map(({ id, guns }) => [
      id,
      guns.map(({ style }) => style),
    ]);
    expect(seen).toEqual([
      ['stock', ['laser.s2']],
      ['custom rack', ['missile.lrm.s2.r10']],
    ]);
  });

  it('checks the second and third seats of each arm in ordinary and mixed orders', () => {
    const rows = sameArmLoadouts(['ATM 12', 'LRM 5']);
    for (const arm of [L.LEFT_ARM, L.RIGHT_ARM]) {
      const names = rows
        .filter(({ loadout }) => loadout.every((g) => g.location === arm))
        .map(({ loadout }) => loadout.map((g) => g.name));
      expect(names).toEqual(
        expect.arrayContaining([
          ['LRM 10', 'LRM 10'],
          ['LRM 15', 'LRM 15', 'LRM 10'],
          ['LRM 10', 'LRM 15', 'LRM 15'],
          ['LRM 10', 'Large Laser', 'SRM 2', 'LRM 5'],
          ['ATM 12', 'LRM 5'],
        ]),
      );
    }
  });

  it('draws every custom loadout the models are checked with', () => {
    const { FRONT, REAR } = HardpointFacing;
    const chest = (['CENTER', 'LEFT', 'RIGHT'] as const).flatMap((side, i) =>
      [FRONT, REAR].map((facing) =>
        seat(side + facing, [(i - 1) * 9, 6, 60], {
          section: S[`${side}_TORSO`],
          location: L[`${side}_TORSO`],
          facing,
        }),
      ),
    );
    const arms = (['LEFT', 'RIGHT'] as const).map((side, i) =>
      seat(side + 'arm', [i * 32 - 16, 1.5, 50], {
        section: S[`${side}_FOREARM`],
        location: L[`${side}_ARM`],
      }),
    );
    const drawn = fittedGuns(view([...chest, ...arms], customLoadouts));
    const list = drawn.map(({ id, guns }) => {
      const places = guns.map(({ seat: at }) => `${at.location} ${at.facing}`);
      return [id.split(' ')[0], ...places.sort()].join(', ');
    });
    const { LEFT_TORSO, RIGHT_TORSO, LEFT_ARM, RIGHT_ARM, CENTER_TORSO } = L;
    expect(list).toEqual([
      ...Array<string>(17).fill(
        `chest, ${LEFT_TORSO} ${FRONT}, ${RIGHT_TORSO} ${FRONT}`,
      ),
      ...Array<string>(17).fill(
        `arms, ${LEFT_ARM} ${FRONT}, ${RIGHT_ARM} ${FRONT}`,
      ),
      `rear, ${CENTER_TORSO} ${REAR}, ${LEFT_TORSO} ${REAR}, ${RIGHT_TORSO} ${REAR}`,
    ]);
    for (const at of [L.LEFT_ARM, L.LEFT_TORSO]) {
      const guns = drawn.flatMap((d) => d.guns);
      const racks = guns.filter(
        (g) => g.seat.location === at && g.seat.facing === FRONT,
      );
      expect(new Set(racks.map((g) => g.style)).size).toBe(17);
    }
  });

  it.each([
    ['no loadouts', [], 'plain has no loadouts to look at'],
    ['no guns', [{ id: 'bare', loadout: [] }], 'bare draws 0 of 0 guns'],
    [
      'a gun without a place',
      [{ id: 'full', loadout: [laser('a'), laser('b')] }],
      'full leaves off b',
    ],
  ])('stops at %s, in every check', (_, loadouts, message) => {
    const options = view([FREE], loadouts);
    for (const check of [fittedGuns, coveredWindows, hiddenMuzzles])
      expect(() => check(options)).toThrow(message);
  });
});

/** A surface without a single triangle, which nothing can see. */
const VOID: IMiniatureSurface = {
  ...ARM,
  positions: new Float32Array(),
  indices: new Uint32Array(),
};

describe('a gun which draws nothing', () => {
  it.each([
    ['no surface', []],
    ['a surface without triangles', [VOID]],
  ])('stops every check when it has %s', (_, nothing) => {
    for (const check of [fittedGuns, coveredWindows, hiddenMuzzles]) {
      jest
        .mocked(seatHardware)
        .mockReturnValueOnce({ supports: [ARM], weapons: [nothing] });
      expect(() => check(view([FREE]))).toThrow('stock draws nothing on free');
    }
  });
});

describe('the cockpit window', () => {
  it('is clear with a gun on the arm and hidden by one before the glass', () => {
    expect(coveredWindows(view([FREE]))).toEqual([]);
    const hidden = coveredWindows(view([FACE]));
    expect(hidden).toContainEqual(expect.stringMatching(/^stock: 0 turned, 0/));
  });

  it('is hidden by a bracket alone', () => {
    // The gun stays on the arm, and its bracket reaches over to the glass.
    const saddle = { center: [-16, 5, 41], size: [4, 0.5, 4] } as const;
    const wide = seat('wide', [16, 1.5, 50], { saddle });
    expect(coveredWindows(view([wide]))).not.toEqual([]);
  });

  it('is looked at in custom loadouts too', () => {
    const loadouts = [
      { id: 'stock', loadout: [laser('a')] },
      { id: 'custom', loadout: [laser('a'), laser('b')] },
    ];
    const hidden = coveredWindows(view([FREE, FACE], loadouts));
    expect(new Set(hidden.map((line) => line.split(':')[0]))).toEqual(
      new Set(['custom']),
    );
  });

  it('has to be there', () => {
    const blind = BODY.filter(({ material }) => material !== M.Eye);
    expect(() => coveredWindows(view([FREE], undefined, blind))).toThrow(
      'No window to see',
    );
    expect(() =>
      coveredWindows({ ...view([FREE]), isPane: () => false }),
    ).toThrow('No window to see');
  });
});

describe('the muzzles', () => {
  const plate = (y: number) => part([15.5, 20], [y, y + 0.5], [45, 55]);
  const LRM = [{ id: 'custom', loadout: [rack('a')] }];

  it('are clear on an open arm, for stock and custom loadouts', () => {
    expect(hiddenMuzzles(view([FREE]))).toEqual([]);
    expect(hiddenMuzzles(view([FREE], LRM))).toEqual([]);
  });

  it.each([
    ['stock', undefined, /^stock: free laser\.s2, /],
    ['custom', LRM, /^custom: free missile\.lrm\.s2\.r10, /],
  ])('are hidden by the body in a %s loadout', (_, loadouts, line) => {
    const hidden = hiddenMuzzles(view([FREE], loadouts, [...BODY, plate(20)]));
    expect(hidden).toEqual([expect.stringMatching(line)]);
  });

  it('are hidden by another gun', () => {
    const ahead = seat('ahead', [16, 14, 50]);
    expect(hiddenMuzzles(view([FREE, ahead]))).toEqual([
      expect.stringMatching(/^stock: free laser\.s2, /),
    ]);
  });

  it('are hidden by the bracket of the gun itself', () => {
    const center: Place = [0, 15, 0];
    const own = seat('own', [16, 1.5, 50], {
      saddle: { center, size: [2, 0.5, 2] },
    });
    expect(hiddenMuzzles(view([own]))).toEqual([
      expect.stringMatching(/^stock: own laser\.s2, /),
    ]);
  });

  it('are hidden by the bracket of another gun', () => {
    const far = seat('far', [30, 1.5, 50], {
      saddle: { center: [-14, 15, 0], size: [4, 0.5, 4] },
    });
    expect(hiddenMuzzles(view([FREE, far]))).toContainEqual(
      expect.stringMatching(/^stock: free laser\.s2, /),
    );
  });

  it('are looked at from behind on a rear gun', () => {
    const back = seat('back', [16, -5.5, 50], { facing: HardpointFacing.REAR });
    const { rest } = back.anchor as Extract<
      ISeatHardpoint['anchor'],
      { rest: unknown }
    >;
    const rear = {
      ...back,
      anchor: { ...back.anchor, rest: { ...rest, forward: [0, -1, 0] } },
    } as ISeatHardpoint;
    const loadouts = [
      { id: 'stock', loadout: [{ ...laser('a'), isRearMounted: true }] },
    ];
    expect(hiddenMuzzles(view([rear], loadouts, [...BODY, plate(20)]))).toEqual(
      [],
    );
    expect(
      hiddenMuzzles(view([rear], loadouts, [...BODY, plate(-20)])),
    ).toHaveLength(1);
  });

  describe('of a launcher in a round housing', () => {
    const lying = seat('lying', [16, 0, 60], {
      extraPoint: {
        ...{ width: 9, height: 9, length: 9 },
        side: GunSide.Bottom,
        drum: { gap: 3, rise: 0 },
      },
    });
    const [{ guns }] = fittedGuns(view([lying], LRM));
    const [drum] = guns;
    // Its front ends at y 9, and its rim is lowest over the point.
    const lip = (top: number) => part([15, 17], [7, 9.5], [59.5, top]);

    it('may touch the rim with its own cradle', () => {
      expect(hiddenShare({ ...drum, supports: [lip(60.3)] }, BODY)).toBe(0);
    });

    it('may not cover a part of a tube with it', () => {
      const covered = { ...drum, supports: [lip(61.2)] };
      expect(hiddenShare(covered, BODY)).toBeGreaterThan(0);
    });

    it('may not be touched there by anything else', () => {
      expect(hiddenShare(drum, [...BODY, lip(60.3)])).toBeGreaterThan(0);
    });
  });

  describe('of a gun with a part ahead of its face', () => {
    // The face lies at y 5, and a sight on its rim reaches 3 farther.
    const drawn = (style: ModuleStyle, sight: Span) => ({
      seat: FREE,
      style,
      supports: [],
      sizing: { tonnage: 50 },
      surfaces: [
        part([10, 20], [0, 5], [40, 50]),
        part([10, 12], [0, 8], sight),
      ],
    });
    const cover = [part([14, 18], [5.5, 6], [43, 47])];
    const guns = [
      drawn('laser.s2', [40, 42]),
      // Nearly a third of a launcher may stand farther ahead than the rest.
      { ...drawn('missile.lrm.s2.r10', [40, 50]) },
    ];
    guns[1].surfaces.push(part([10, 13], [0, 8], [40, 50]));

    it.each(guns)('are hidden by a cover over the face of a $style', (gun) => {
      expect(hiddenShare(gun, BODY)).toBe(0);
      expect(hiddenShare(gun, cover)).toBeGreaterThan(0.1);
    });

    it('may stand in armor behind the face', () => {
      const [gun] = guns;
      const housing = part([5, 25], [0, 2], [35, 55]);
      const sleeve = [part([5, 9], [0, 3], [35, 55])];
      const wide = { ...gun, surfaces: [...gun.surfaces, housing] };
      expect(hiddenShare(wide, sleeve)).toBe(0);
    });
  });

  it('have to be there', () => {
    const speck = [
      part([0, 100], [0, 1], [0, 1]),
      part([0, 1], [5, 6], [0, 9]),
    ];
    const [{ guns }] = fittedGuns(view([FREE], LRM));
    const gun = { ...guns[0], surfaces: speck };
    expect(() => hiddenShare(gun, BODY)).toThrow('No muzzle to see on free');
    for (const surfaces of [[], [VOID]])
      expect(() => hiddenMuzzles({ ...view([FREE]), surfaces })).toThrow(
        'plain has no body',
      );
  });
});

describe('the armor of a section', () => {
  const own = sectionArmor(BODY, table(FREE));
  const depths = (section: S) => {
    const { min, max } = own(section).tree.box;
    return [min.z, max.z].map((z) => Number(z.toFixed(1)));
  };

  it('leaves out what lies beyond it', () => {
    expect(depths(S.RIGHT_FOREARM)).toEqual([40, 60]);
    expect(depths(S.RIGHT_HAND)).toEqual([34, 39.9]);
    expect(depths(S.CENTER_TORSO)).toEqual([45, 100]);
  });

  it('has to be there', () => {
    expect(() => own(S.LEFT_FOREARM)).toThrow(
      'The body has no armor for its left-forearm',
    );
  });
});

describe('the bracket of a gun', () => {
  const armor = sectionArmor(BODY, table(FREE))(S.RIGHT_FOREARM).mesh;
  const gun = [part([15, 17], [2.5, 8], [49, 51])];
  const plate = (y: number, z = 50) =>
    part([15, 17], [y, y + 1.5], [z - 1, z + 1]);
  // It crosses each of the brackets below, so that only their rest differs.
  const tall = [part([15.5, 16.5], [0, 8], [45, 65])];
  const held = (supports: IMiniatureSurface[], at = FREE) =>
    heldShares(
      at,
      { supports, weapons: [supports.length ? tall : gun] },
      armor,
    );

  it('rests on the armor, and not on a gap or beyond the edge', () => {
    expect(held([plate(1.5)])).toEqual([1]);
    expect(held([plate(2.1)])).toEqual([0]);
    expect(held([plate(1.5, 60)])).toEqual([0.5]);
    expect(0.5).toBeLessThan(HELD);
  });

  it('is measured for every support', () => {
    expect(held([plate(1.5), plate(2.1)])).toEqual([1, 0]);
  });

  it('is the gun itself where nothing else carries it', () => {
    expect(held([])).toEqual([0]);
    const sunk = [part([15, 17], [1.5, 8], [49, 51])];
    const bare = { supports: [], weapons: [sunk, gun] };
    expect(heldShares(FREE, bare, armor)).toEqual([1, 0]);
  });

  it('lies on the side which the point states', () => {
    const extraPoint = { width: 9, height: 9, length: 9 };
    const under = seat('under', [16, 0, 60], {
      extraPoint: { ...extraPoint, side: GunSide.Bottom },
    });
    const post = (z: number) => part([15, 17], [-2, 1], [z, z + 2]);
    expect(held([post(59.5)], under)).toEqual([1]);
    expect(held([post(60.5)], under)).toEqual([0]);
  });

  it('comes from the drawn hardware', () => {
    const at = (depth: number) =>
      seat('free', [16, 1.5, 50], {
        saddle: { center: [0, depth, 0], size: [2, 1, 2] },
      });
    const share = (s: ISeatHardpoint) =>
      heldShares(
        s,
        seatHardware(s, ['laser.s2'], MountLevel.Board, {
          tonnage: 50,
        }),
        armor,
      );
    expect(share(at(0.6))).toEqual([1]);
    expect(share(at(3))).toEqual([0]);
  });

  it('is a post which rests on its foot, not on the plate it carries', () => {
    const post = seat('post', [16, 0, 60], {
      extraPoint: { width: 9, height: 9, length: 9, side: GunSide.Bottom },
      saddle: { center: [0, 0, 1], size: [2, 2, 2] },
    });
    // The plate on top of it reaches past the edge of the arm.
    const support = surface(
      G.Upper,
      box([15, 17], [-2, 1], [59.5, 62]),
      box([15, 27], [-2, 1], [61, 62]),
    );
    const above = [part([15, 17], [-2, 6], [61.5, 64])];
    const hardware = { supports: [support], weapons: [above] };
    expect(heldShares(post, hardware, armor)).toEqual([1]);
  });

  it('counts the flat back of a bare gun, not a flange farther ahead', () => {
    const flanged = [
      part([15, 17], [1.5, 8], [49, 51]),
      part([15, 27], [2.5, 3], [49, 51]),
    ];
    const bare = { supports: [], weapons: [flanged] };
    expect(heldShares(FREE, bare, armor)).toEqual([1]);
  });

  it('rests on nothing where it starts behind the armor', () => {
    expect(held([part([15, 17], [-8, 3], [49, 51])])).toEqual([0]);
  });

  it('has to carry the gun', () => {
    const loose = [part([15, 17], [12, 18], [49, 51])];
    const hardware = { supports: [plate(1.5)], weapons: [gun, loose] };
    expect(heldShares(FREE, hardware, armor)).toEqual([1, 0]);
  });

  it('has to be there, and to carry a gun', () => {
    for (const supports of [[], [plate(1.5)]])
      for (const weapons of [[], [[]], [[VOID]], [tall, [VOID]]])
        expect(() => heldShares(FREE, { supports, weapons }, armor)).toThrow(
          'No gun on free',
        );
    expect(() => held([VOID])).toThrow('A part without a rear face');
  });
});

describe('the way out of a jet', () => {
  const JET: IJet = {
    part: 'left jet',
    middle: [0, -6, 60],
    out: [0, -1, 0],
    half: [2, 1],
    reach: 10,
  };
  const blocked = jetPaths(
    [JET, { ...JET, part: 'low jet', middle: [0, -5, 20] }],
    BODY,
  );

  it('is clear beside it and blocked by hardware in it', () => {
    expect(blocked([part([3, 6], [-9, -7], [59, 61])])).toEqual([]);
    expect(blocked([part([1, 6], [-9, -7], [59, 61])])).toEqual(['left jet']);
    expect(blocked([part([-1, 1], [-20, -17], [59, 61])])).toEqual([]);
  });

  it('is blocked by a barrel which only crosses it', () => {
    expect(blocked([part([-30, 30], [-9, -8.8], [60, 60.2])])).toEqual([
      'left jet',
    ]);
  });

  it('is found among all hardware of a loadout', () => {
    const clear = part([3, 6], [-9, -7], [59, 61]);
    const low = part([1, 6], [-9, -7], [19, 21]);
    expect(blocked([clear, low])).toEqual(['low jet']);
  });

  it('has to be there', () => {
    expect(() => jetPaths([], BODY)).toThrow('No jets to keep clear');
    for (const nothing of [[], [VOID]])
      expect(() => blocked(nothing)).toThrow(
        'No hardware to look for in the jets',
      );
    expect(() => jetPaths([{ ...JET, half: [0, 1] }], BODY)).toThrow(
      'left jet has no size',
    );
  });
});
