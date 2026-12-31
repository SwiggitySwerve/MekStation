/** @spec docs/miniature-weapon-mounts.md */
import { MechLocation } from '@/types/construction/CriticalSlotAllocation';

import type { IMiniatureMount } from '../../miniatureWorkshop/loadout/types';

import { galleryPrintIds } from '../../miniatureAssets/gallery';
import { isModuleStyle } from '../../miniatureAssets/weapons';
import { applyFrame, frameErrors } from '../../miniatureHierarchy/frames';
import {
  loadBodySeats,
  WEAPON_FITTINGS,
  type IWeaponSeat,
  type IWeaponShape,
} from '../fittings';
import { fitWeapons, modelledStyle } from '../fitWeapons';
import { BODY_POINTS } from '../points';
import { seatedFrame } from '../seatFrame';
import { MARAUDER_SEATS as seats } from './weaponFiles.test-support';

const gun = (
  equipmentId: string,
  location: MechLocation | undefined,
  more: Partial<IMiniatureMount> = {},
): IMiniatureMount => ({
  instanceId: equipmentId + ':' + location,
  equipmentId,
  name: equipmentId,
  location,
  ...more,
});
const MAD_3R = [
  gun('ppc', MechLocation.LEFT_ARM),
  gun('medium-laser', MechLocation.LEFT_ARM),
  gun('ppc', MechLocation.RIGHT_ARM),
  gun('medium-laser', MechLocation.RIGHT_ARM),
  gun('ac-5', MechLocation.RIGHT_TORSO),
];
const drawn = (fit: ReturnType<typeof fitWeapons>) =>
  fit.weapons.map((w) => [w.mount.equipmentId, w.seat.id, w.shape.id]);

describe('the fittings files', () => {
  it('lists each shape once, with a known style and at least one pad', () => {
    const ids = WEAPON_FITTINGS.shapes.map((s) => s.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const shape of WEAPON_FITTINGS.shapes) {
      expect(isModuleStyle(shape.style)).toBe(true);
      expect(shape.contacts.length).toBeGreaterThan(0);
      const [lo, hi] = shape.box;
      expect(lo.every((v, d) => v < hi[d])).toBe(true);
      expect(shape.board.triangles).toBeLessThan(shape.studio.triangles);
      for (const { sha256, bytes } of [shape.board, shape.studio]) {
        expect(sha256).toMatch(/^[0-9a-f]{64}$/);
        expect(bytes).toBeGreaterThan(0);
      }
    }
  });

  it('has points for exactly the bodies the manifest names', () => {
    expect(Object.keys(BODY_POINTS)).toEqual(
      WEAPON_FITTINGS.bodies.map((b) => b.id),
    );
  });

  it('has nothing for a body without points', async () => {
    for (const id of ['no-such-body', 'constructor'])
      await expect(loadBodySeats(id)).rejects.toThrow(
        'No connection points for ' + id,
      );
  });

  it.each(WEAPON_FITTINGS.bodies.map((b) => b.id))(
    'names on %s only shapes with a pad for the point',
    async (id) => {
      expect((await BODY_POINTS[id]()).default).toMatchObject({ id });
      const seats = await loadBodySeats(id);
      expect(galleryPrintIds()).toContain(id);
      expect(new Set(seats.map((s) => s.id)).size).toBe(seats.length);
      for (const seat of seats) {
        expect(Object.values(MechLocation)).toContain(seat.location);
        expect(new Set(seat.fits).size).toBe(seat.fits.length);
        const fits = seat.fits.map((i) => WEAPON_FITTINGS.shapes[i]);
        expect(fits.length).toBeGreaterThan(0);
        for (const { contacts } of fits) {
          const frame = seatedFrame(seat, contacts, 1)!;
          expect(frameErrors(frame)).toEqual([]);
          // It fires the way its point says: ahead, or to the rear.
          expect(Math.sign(frame.forward[1])).toBe(seat.rear ? -1 : 1);
        }
        // The stock weapon can always go back on its own point.
        if (seat.style) expect(fits.map((s) => s.style)).toContain(seat.style);
      }
    },
  );
});

describe('fitWeapons', () => {
  it('keeps the Dragonfly H torso guns in place with compact pulse shapes', async () => {
    const points = await loadBodySeats('dragonfly-original');
    const { LEFT_TORSO, RIGHT_TORSO } = MechLocation;
    const loadout = [
      gun('clan-ams', LEFT_TORSO),
      gun('clan-er-medium-laser', LEFT_TORSO),
      gun('clan-small-pulse-laser', LEFT_TORSO),
      gun('clan-er-medium-laser', RIGHT_TORSO),
      gun('clan-small-pulse-laser', RIGHT_TORSO),
    ];
    const fit = fitWeapons(points, loadout, 40);
    expect(fit.leftOff).toEqual([]);
    expect(drawn(fit)).toEqual([
      ['clan-ams', 'left-torso-1', 'additions-meridian-nightjar'],
      ['clan-er-medium-laser', 'left-torso-x2', 'additions-browline-horizon'],
      ['clan-small-pulse-laser', 'left-torso-x1', 'pulse-sidecar-eye'],
      ['clan-er-medium-laser', 'right-torso-2', 'additions-browline-horizon'],
      ['clan-small-pulse-laser', 'right-torso-1', 'pulse-sidecar-eye'],
    ]);
  });

  it('draws every stock weapon of the MAD-3R in its checked shape', () => {
    const fit = fitWeapons(seats, MAD_3R, 75);
    expect(fit.leftOff).toEqual([]);
    expect(drawn(fit)).toEqual([
      ['ppc', 'left-arm-1', 'ppc-torso-collar'],
      ['medium-laser', 'left-arm-2', 'laser-chin-collar'],
      ['ppc', 'right-arm-1', 'ppc-torso-collar'],
      ['medium-laser', 'right-arm-2', 'laser-chin-collar'],
      ['ac-5', 'right-torso-1', 'additions-ridgeback-longspur'],
    ]);
    for (const { frame, seat, shape } of fit.weapons) {
      expect(frameErrors(frame)).toEqual([]);
      const miss = shape.contacts.map(({ point }) =>
        Math.hypot(
          ...applyFrame(frame, point).map((v, i) => v - seat.origin[i]),
        ),
      );
      expect(Math.min(...miss)).toBeLessThan(1e-8);
    }
  });

  it('gives a stock weapon its own point whatever the order of the list', () => {
    const fit = fitWeapons(seats, [...MAD_3R].reverse(), 75);
    expect(new Set(drawn(fit).map(String))).toEqual(
      new Set(drawn(fitWeapons(seats, MAD_3R, 75)).map(String)),
    );
  });

  it('draws the shape the player chose, and only at that point', () => {
    const fit = fitWeapons(seats, MAD_3R, 75, {
      'right-arm-1': 'ppc-fluted-gauntlet',
    });
    const usual = drawn(fitWeapons(seats, MAD_3R, 75));
    expect(usual[2]).toEqual(['ppc', 'right-arm-1', 'ppc-torso-collar']);
    expect(drawn(fit)).toEqual(
      usual.with(2, ['ppc', 'right-arm-1', 'ppc-fluted-gauntlet']),
    );
  });

  // A shape choice on a crowded design must keep every other weapon in place.
  const many = (id: string, location: MechLocation, count: number) =>
    Array.from({ length: count }, (_, i) =>
      gun(id, location, { instanceId: [id, location, i].join() }),
    );
  it('keeps the Piranha’s other lasers when a launcher fills the right torso', async () => {
    const points = await loadBodySeats('piranha-original');
    const { LEFT_TORSO, RIGHT_TORSO, LEFT_ARM, RIGHT_ARM, CENTER_TORSO } =
      MechLocation;
    const others = [
      gun('medium-heavy-laser', LEFT_ARM),
      gun('medium-heavy-laser', RIGHT_ARM),
      ...many('clan-er-micro-laser', LEFT_TORSO, 6),
      gun('small-heavy-laser', CENTER_TORSO),
    ];
    const armed = [
      ...others,
      gun('lrm-20', RIGHT_TORSO),
      ...many('clan-er-micro-laser', RIGHT_TORSO, 5),
    ];
    const fit = fitWeapons(points, armed, 20);
    expect(fit.leftOff).toEqual([]);
    expect(fit.weapons.map((w) => w.mount)).toEqual(armed);
    expect(new Set(fit.weapons.map((w) => w.seat.id)).size).toBe(armed.length);
    expect(drawn(fit).slice(0, others.length)).toEqual(
      drawn(fitWeapons(points, others, 20)),
    );
  });

  it('keeps the Thug PPC on its own point when a different housing fits', async () => {
    const points = await loadBodySeats('thug-original');
    const arm = MechLocation.LEFT_ARM;
    const ppc = gun('ppc', arm);
    const pair = [ppc, gun('medium-pulse-laser', arm)];
    const usual = fitWeapons(points, [ppc], 80).weapons[0];
    const fit = fitWeapons(points, pair, 80);
    expect(fit.leftOff).toEqual([]);
    expect(fit.weapons[0].seat).toBe(usual.seat);
    expect(fit.weapons[0].shape).not.toBe(usual.shape);
  });

  it.each([
    [
      'locust-original',
      20,
      [
        gun('medium-laser', MechLocation.CENTER_TORSO),
        gun('srm-6', MechLocation.CENTER_TORSO),
      ],
    ],
    [
      'javelin-original',
      30,
      [
        gun('medium-pulse-laser', MechLocation.RIGHT_TORSO),
        gun('er-medium-laser', MechLocation.RIGHT_TORSO),
        gun('ac-10', MechLocation.RIGHT_TORSO),
      ],
    ],
    [
      'tarantula-original',
      25,
      [
        gun('lrm-15', MechLocation.LEFT_TORSO),
        gun('medium-laser', MechLocation.RIGHT_TORSO),
        gun('streak-srm-2', MechLocation.CENTER_TORSO),
      ],
    ],
    [
      'katana-crockett-original',
      85,
      [
        gun('lrm-20', MechLocation.LEFT_ARM),
        gun('small-laser', MechLocation.LEFT_ARM),
        gun('large-laser', MechLocation.RIGHT_ARM),
        gun('small-laser', MechLocation.RIGHT_ARM),
        gun('srm-6', MechLocation.LEFT_TORSO),
        gun('lb-10-x-ac', MechLocation.LEFT_TORSO),
        gun('srm-6', MechLocation.RIGHT_TORSO),
      ],
    ],
    [
      'iron-cheetah-original',
      100,
      [
        ...many('clan-large-pulse-laser', MechLocation.LEFT_ARM, 2),
        ...many('clan-machine-gun', MechLocation.LEFT_ARM, 4),
        gun('clan-uac-20', MechLocation.RIGHT_ARM),
        gun('clan-machine-gun', MechLocation.RIGHT_ARM),
        gun('clan-streak-srm-6', MechLocation.LEFT_TORSO),
        gun('lrm-20', MechLocation.LEFT_TORSO),
        gun('clan-streak-srm-6', MechLocation.RIGHT_TORSO),
      ],
    ],
    [
      'flashfire-original',
      30,
      [
        gun('medium-pulse-laser', MechLocation.LEFT_ARM),
        ...many('flamer', MechLocation.LEFT_ARM, 2),
        ...many('srm-6', MechLocation.RIGHT_ARM, 2),
        gun('ppc', MechLocation.RIGHT_ARM),
        ...many('flamer', MechLocation.RIGHT_ARM, 2),
      ],
    ],
    [
      'xanthos-original',
      100,
      [
        gun('lrm-10', MechLocation.CENTER_TORSO),
        ...many('er-medium-laser', MechLocation.CENTER_TORSO, 2),
        ...many('small-pulse-laser', MechLocation.CENTER_TORSO, 2),
      ],
    ],
    [
      'naga-original',
      80,
      [
        gun('clan-arrow-iv-launcher', MechLocation.LEFT_TORSO),
        gun('clan-arrow-iv-launcher', MechLocation.RIGHT_TORSO),
        gun('clan-er-small-laser', MechLocation.LEFT_TORSO),
        gun('clan-er-small-laser', MechLocation.RIGHT_TORSO),
        gun('clan-er-small-laser', MechLocation.CENTER_TORSO),
      ],
    ],
    [
      'minsk-original',
      70,
      [
        gun('clan-streak-srm-6', MechLocation.LEFT_TORSO),
        gun('clan-small-pulse-laser', MechLocation.LEFT_TORSO),
        gun('clan-mech-mortar-4', MechLocation.LEFT_TORSO),
      ],
    ],
    [
      'catapult-original',
      65,
      [
        ...many('ppc', MechLocation.LEFT_ARM, 1),
        ...many('rl20', MechLocation.LEFT_ARM, 1),
        ...many('rl20', MechLocation.RIGHT_ARM, 3),
        ...many('rl20', MechLocation.LEFT_TORSO, 2),
        ...many('rl20', MechLocation.RIGHT_TORSO, 2),
        ...many('medium-laser', MechLocation.CENTER_TORSO, 2),
      ],
    ],
    [
      'hunchback-original',
      50,
      [
        ...many('medium-laser', MechLocation.LEFT_ARM, 1),
        ...many('medium-laser', MechLocation.RIGHT_ARM, 1),
        ...many('lrm-10', MechLocation.RIGHT_TORSO, 2),
        ...many('medium-laser', MechLocation.RIGHT_TORSO, 3),
        ...many('small-laser', MechLocation.HEAD, 1),
      ],
    ],
  ])(
    'changes one weapon and no other for every shape on %s',
    async (id, tonnage, loadout) => {
      const points = await loadBodySeats(id);
      const usual = fitWeapons(points, loadout, tonnage);
      expect(usual.weapons).toHaveLength(loadout.length);
      let offered = 0;
      for (const [i, { seat, shape, options }] of usual.weapons.entries()) {
        expect(options[0]).toBe(shape);
        for (const option of options) {
          offered++;
          const fit = fitWeapons(points, loadout, tonnage, {
            [seat.id]: option.id,
          });
          const [name] = drawn(usual)[i];
          expect(drawn(fit)).toEqual(
            drawn(usual).with(i, [name, seat.id, option.id]),
          );
          // It can be taken back, and the list does not lose what is shown.
          expect(fit.weapons[i].options[0]).toBe(shape);
          expect(fit.weapons[i].options).toContain(option);
        }
      }
      expect(offered).toBeGreaterThan(usual.weapons.length);
    },
  );

  it('ignores a chosen shape of another weapon', () => {
    const fit = fitWeapons(seats, MAD_3R, 75, {
      'right-arm-1': 'laser-chin-collar',
    });
    expect(drawn(fit)[2]).toEqual(['ppc', 'right-arm-1', 'ppc-torso-collar']);
  });

  it('puts a changed weapon on the point of the one it replaced', () => {
    const [ppc, laser, ...rest] = MAD_3R;
    const swapped = [gun('large-laser', ppc.location), laser, ...rest];
    const fit = fitWeapons(seats, swapped, 75);
    expect(fit.leftOff).toEqual([]);
    expect(fit.weapons[0].seat.id).toBe('left-arm-1');
    expect(fit.weapons[0].shape.style).toBe('laser.s3');
    expect(fit.weapons[1].seat.id).toBe('left-arm-2');
  });

  it('fits a custom mortar on the Marauder deck without disturbing either arm', () => {
    const mortar = gun('is-mech-mortar-1-registry', MechLocation.RIGHT_TORSO, {
      name: "'Mech Mortar 1",
    });
    const fit = fitWeapons(seats, [...MAD_3R.slice(0, 4), mortar], 75);
    expect(fit.leftOff).toEqual([]);
    expect(drawn(fit)).toEqual([
      ...drawn(fitWeapons(seats, MAD_3R, 75)).slice(0, 4),
      [mortar.equipmentId, 'right-torso-1', 'artillery-mortar-box'],
    ]);
    expect(fit.weapons[4].frame.up[2]).toBeGreaterThan(0.9);
  });

  it('gives the large port to the large weapon', () => {
    const [ppc, laser] = MAD_3R;
    const large = gun('large-laser', ppc.location);
    const seat = (loadout: IMiniatureMount[]) =>
      fitWeapons(seats, loadout, 75).weapons.map((w) => w.seat.id);
    expect(seat([large])).toEqual(['left-arm-1']);
    expect(seat([laser, large])).toEqual(['left-arm-2', 'left-arm-1']);
  });

  it('fills the points of the stock weapons before the added ones', () => {
    const torso = MechLocation.RIGHT_TORSO;
    const one = fitWeapons(seats, [gun('ppc', torso)], 75);
    expect(one.weapons[0].seat.id).toBe('right-torso-1');
    const two = fitWeapons(seats, [...MAD_3R, gun('medium-laser', torso)], 75);
    expect(two.leftOff).toEqual([]);
    expect(two.weapons[5].seat.style).toBeUndefined();
    expect(two.weapons[5].seat.location).toBe(torso);
  });

  it('never moves a weapon to another location or facing', () => {
    const stock = seats.filter((s) => s.style);
    const extra = [
      ...MAD_3R,
      gun('small-laser', MechLocation.HEAD),
      gun('medium-laser', MechLocation.LEFT_ARM, { instanceId: 'third' }),
      gun('medium-laser', MechLocation.RIGHT_TORSO, { isRearMounted: true }),
      gun('srm-6', undefined),
    ];
    const fit = fitWeapons(stock, extra, 75);
    expect(fit.weapons).toHaveLength(5);
    expect(fit.leftOff.map((m) => m.instanceId).sort()).toEqual([
      'medium-laser:Right Torso',
      'small-laser:Head',
      'srm-6:undefined',
      'third',
    ]);
  });

  const headSeat = (id: string, x: number, fits: number[]): IWeaponSeat => ({
    id,
    location: MechLocation.HEAD,
    face: 'front',
    origin: [x, 0, 0],
    fits,
  });

  it('keeps the usual pulse port and offers a compact laser there', () => {
    const index = (id: string) =>
      WEAPON_FITTINGS.shapes.findIndex((s) => s.id === id);
    const compact = index('pulse-cheek-plate');
    const regular = index('pulse-sidecar-eye');
    const points = [
      headSeat('narrow', 0, [compact]),
      headSeat('usual', 15, [regular, compact]),
    ];
    const pulse = gun('small-pulse-laser', MechLocation.HEAD);
    const fit = fitWeapons(points, [pulse], 50);
    expect(drawn(fit)).toEqual([
      ['small-pulse-laser', 'usual', 'pulse-sidecar-eye'],
    ]);
    expect(fit.weapons[0].options.map((s) => s.id)).toContain(
      'pulse-cheek-plate',
    );
    expect(
      drawn(fitWeapons(points, [pulse], 50, { usual: 'pulse-cheek-plate' })),
    ).toEqual([['small-pulse-laser', 'usual', 'pulse-cheek-plate']]);
    const pair = fitWeapons(
      points,
      [pulse, { ...pulse, instanceId: 'second' }],
      50,
    );
    expect(pair.leftOff).toEqual([]);
    expect(drawn(pair)).toContainEqual([
      'small-pulse-laser',
      'narrow',
      'pulse-cheek-plate',
    ]);
  });

  it('checks a compact laser against the stock gun even on a matching point', () => {
    const head = MechLocation.HEAD;
    const points = ['pulse-sidecar-eye', 'pulse-cheek-plate'].map(
      (id): IWeaponSeat => ({
        ...headSeat(id, 0, [
          WEAPON_FITTINGS.shapes.findIndex((s) => s.id === id),
        ]),
        style: 'pulse.s1',
      }),
    );
    const loadout = many('small-pulse-laser', head, 2);
    const fit = fitWeapons(points, loadout, 50);
    expect(fit.leftOff).toEqual([loadout[1]]);
    expect(fit.weapons.map((w) => w.seat.id)).toEqual(['pulse-sidecar-eye']);
  });

  it('uses a reserve point only for a missing weapon', () => {
    const laser = WEAPON_FITTINGS.shapes.findIndex(
      (s) => s.style === 'laser.s2',
    );
    const usual = headSeat('usual', 0, [laser]);
    const spare: IWeaponSeat = {
      ...headSeat('spare', 15, [laser]),
      reserve: true,
    };
    const points = [spare, usual];
    const guns = many('medium-laser', MechLocation.HEAD, 2);
    expect(fitWeapons(points, [guns[0]], 50).weapons[0].seat).toBe(usual);
    const fit = fitWeapons(points, guns, 50);
    expect(fit.leftOff).toEqual([]);
    expect(fit.weapons.map((w) => w.seat.id)).toEqual(['usual', 'spare']);
  });

  it('moves a stock gun onto a reserve when only its point fits another gun', () => {
    const index = (style: string) =>
      WEAPON_FITTINGS.shapes.findIndex((s) => s.style === style);
    const medium = index('laser.s2');
    const points: IWeaponSeat[] = [
      {
        ...headSeat('regular', 0, [medium, index('laser.s3')]),
        style: 'laser.s2',
      },
      { ...headSeat('reserve', 20, [medium]), reserve: true },
    ];
    const guns = [
      gun('medium-laser', MechLocation.HEAD),
      gun('large-laser', MechLocation.HEAD),
    ];
    const fit = fitWeapons(points, guns, 50);
    expect(fit.leftOff).toEqual([]);
    expect(fit.weapons.map((w) => w.seat.id)).toEqual(['reserve', 'regular']);
  });

  it('checks a matching reserve point against an occupied point', () => {
    const laser = WEAPON_FITTINGS.shapes.findIndex(
      (s) => s.style === 'laser.s2',
    );
    const points: IWeaponSeat[] = [
      { ...headSeat('usual', 0, [laser]), style: 'laser.s2' },
      { ...headSeat('blocked', 0, [laser]), style: 'laser.s2', reserve: true },
    ];
    const guns = many('medium-laser', MechLocation.HEAD, 2);
    const fit = fitWeapons(points, guns, 50);
    expect(fit.leftOff).toEqual([guns[1]]);
    expect(fit.weapons.map((w) => w.seat.id)).toEqual(['usual']);
  });

  const shape = (id: string, half: number): IWeaponShape => ({
    ...WEAPON_FITTINGS.shapes[0],
    id,
    style: 'laser.s2',
    contacts: [{ face: 'back', point: [0, 0, 0] }],
    box: [
      [-half, 0, -half],
      [half, 3, half],
    ],
  });

  it('keeps a visible weapon when two hidden guns would displace it', () => {
    const large = gun('large-laser', MechLocation.HEAD);
    const small = many('medium-laser', MechLocation.HEAD, 2);
    const fit = fitWeapons(
      [
        headSeat('fixed', 0, [0]),
        { ...headSeat('left', -0.9, [1]), reserve: true },
        { ...headSeat('right', 0.9, [1]), reserve: true },
      ],
      [large, ...small],
      50,
      {},
      [{ ...shape('large', 2.5), style: 'laser.s3' }, shape('small', 0.4)],
    );
    expect(fit.weapons.map((w) => w.mount)).toEqual([large]);
    expect(fit.leftOff).toEqual(small);
  });

  /** Two lasers so far apart, each wide or slim, the first listed as usual. */
  const pair = (
    gap: number,
    fits: number[],
    choices: Record<string, string> = {},
  ) => {
    return fitWeapons(
      [headSeat('one', 0, fits), headSeat('two', gap, fits)],
      ['a', 'b'].map((instanceId) =>
        gun('medium-laser', MechLocation.HEAD, { instanceId }),
      ),
      50,
      choices,
      [shape('wide', 1), shape('slim', 0.4)],
    );
  };
  const shown = (fit: ReturnType<typeof fitWeapons>) =>
    fit.weapons.map((w) => w.shape.id);

  it.each([
    [4, ['wide', 'wide']],
    [1.1, ['wide', 'slim']],
    [0.5, ['slim', 'slim']],
    [0, ['wide']],
  ])('draws no weapon inside its neighbor %s away', (gap, expected) => {
    const fit = pair(gap, [0, 1]);
    expect(shown(fit)).toEqual(expected);
    expect(fit.leftOff).toHaveLength(2 - expected.length);
  });

  it('offers and draws no shape which would run into a neighbor', () => {
    const offered = (fit: ReturnType<typeof fitWeapons>) =>
      fit.weapons.map((w) => w.options.map((s) => s.id));
    // Room for one wide shape beside a slim one, not for two.
    const both = ['slim', 'wide'];
    expect(offered(pair(1.3, [1, 0]))).toEqual([both, both]);
    const one = pair(1.3, [1, 0], { two: 'wide' });
    expect(shown(one)).toEqual(['slim', 'wide']);
    expect(offered(one)).toEqual([['slim'], both]);
    const two = pair(1.3, [1, 0], { one: 'wide', two: 'wide' });
    expect(shown(two)).toEqual(['wide', 'slim']);
    expect(two.leftOff).toEqual([]);
    // No room beside the neighbor's usual shape, whatever it wears now.
    const slim = pair(1.1, [0, 1], { one: 'slim', two: 'wide' });
    expect(shown(slim)).toEqual(['slim', 'slim']);
    expect(offered(slim)).toEqual([['wide', 'slim'], ['slim']]);
  });

  it('gives up the best point where that places one weapon more', () => {
    // The small laser fits only the first point, the large one fits both.
    const [large, small] = (['laser.s3', 'laser.s1'] as const).map((style) =>
      WEAPON_FITTINGS.shapes.findIndex((s) => s.style === style),
    );
    const fit = fitWeapons(
      [headSeat('both', 0, [large, small]), headSeat('large', 30, [large])],
      ['large-laser', 'small-laser'].map((id) => gun(id, MechLocation.HEAD)),
      75,
    );
    expect(fit.leftOff).toEqual([]);
    expect(fit.weapons.map((w) => w.seat.id)).toEqual(['large', 'both']);
  });

  it('keeps weapons which fire ahead and to the rear on their own points', () => {
    const laser = WEAPON_FITTINGS.shapes.findIndex(
      (s) => s.style === 'laser.s2',
    );
    const ahead = headSeat('ahead', 0, [laser]);
    const behind = { ...headSeat('behind', 30, [laser]), rear: true as const };
    const at = (points: readonly IWeaponSeat[], isRearMounted: boolean) =>
      fitWeapons(
        points,
        [gun('medium-laser', MechLocation.HEAD, { isRearMounted })],
        50,
      ).weapons.map((w) => w.seat.id);
    expect(at([ahead, behind], true)).toEqual(['behind']);
    expect(at([behind, ahead], false)).toEqual(['ahead']);
    expect(at([ahead], true)).toEqual([]);
  });

  it('leaves out gear which is no weapon', () => {
    const fit = fitWeapons(
      seats,
      [gun('double-heat-sink', MechLocation.LEFT_ARM)],
      75,
    );
    expect(fit).toEqual({ weapons: [], leftOff: [] });
  });
});

describe('modelledStyle', () => {
  const modelled = [...new Set(WEAPON_FITTINGS.shapes.map((s) => s.style))];
  it.each([
    ['ppc.s2', 'ppc.s2'],
    ['ppc.heavy.s3', 'ppc.s2'],
    ['streak.srm.s1.r6', 'streak.srm.s1.r4'],
    ['rotary.s1.r5', 'autocannon.s1.r5'],
    ['autocannon.lb-x.s3.r20', 'autocannon.s3.r20'],
    ['autocannon.ultra.s1.r5', 'autocannon.s1.r5'],
    ['laser.heavy.s3', 'laser.s3'],
    ['pulse.er.s3', 'pulse.s3'],
    ['missile.mrm.s3.r20', 'missile.lrm.s3.r20'],
    ['artillery.s3', 'artillery.s3'],
    ['artillery.s2', 'artillery.s2'],
    ['artillery.arrow-iv.s3', 'artillery.arrow-iv.s3'],
    ['artillery.mortar.s2.r4', 'artillery.mortar.s2.r4'],
  ] as const)('draws %s as %s', (style, expected) => {
    expect(modelledStyle(style, modelled)).toBe(expected);
  });

  it('leaves a weapon out if no related family is available', () => {
    expect(modelledStyle('artillery.s3', ['laser.s3'])).toBeUndefined();
  });
});
