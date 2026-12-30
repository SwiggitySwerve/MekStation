/** The rules of the weapon menu that belong to the menu, not to the game. */
import type { IWeaponPaletteRow } from '../composer.types';

import {
  enemiesInReach,
  lessMount,
  moreMount,
  spread,
  weaponTypes,
  type IMenuReach,
} from '../weaponMenu';

const row = (
  weaponId: string,
  weaponName: string,
  assignedTargetId: string | null = null,
): IWeaponPaletteRow =>
  ({
    weaponId,
    weaponName,
    assignedTargetId,
    toggleDisabled: false,
    mode: 'Direct',
    fireModes: [],
  }) as unknown as IWeaponPaletteRow;

/** weapon -> enemy -> chance and distance */
const reach = (
  table: Record<string, Record<string, readonly [number, number]>>,
): IMenuReach =>
  new Map(
    Object.entries(table).map(([weapon, targets]) => [
      weapon,
      new Map(
        Object.entries(targets).map(([id, [chance, distance]]) => [
          id,
          { chance, distance, need: 7 },
        ]),
      ),
    ]),
  );

const lasers = ['a', 'b', 'c'].map((id) => row(id, 'Medium Laser'));

describe('the enemies in the list', () => {
  it('counts the weapons that reach each one and puts the nearest first', () => {
    const table = reach({
      a: { far: [28, 9], near: [72, 3] },
      b: { near: [58, 3] },
      c: { far: [0, 9] },
    });
    expect(
      enemiesInReach(
        table,
        ['far', 'near', 'hidden'],
        [row('a', 'PPC', 'near'), row('b', 'PPC'), row('c', 'PPC')],
      ),
    ).toEqual([
      {
        id: 'near',
        distance: 3,
        reach: 2,
        aimed: 1,
        forecast: { chance: 72, distance: 3, need: 7 },
      },
      {
        id: 'far',
        distance: 9,
        reach: 1,
        aimed: 0,
        forecast: { chance: 28, distance: 9, need: 7 },
      },
    ]);
  });

  it('keeps an enemy with orders although no weapon reaches it any more', () => {
    expect(
      enemiesInReach(reach({}), ['gone'], [row('a', 'PPC', 'gone')]),
    ).toEqual([{ id: 'gone', distance: undefined, reach: 0, aimed: 1 }]);
  });
});

describe('one row for each type', () => {
  it('joins the locations and counts here, in reach and elsewhere', () => {
    const rows = [
      row('a', 'Medium Laser', 't1'),
      row('p', 'PPC'),
      row('b', 'Medium Laser', 't2'),
      row('c', 'Medium Laser'),
    ];
    const types = weaponTypes(
      rows,
      reach({
        a: { t1: [72, 3] },
        b: { t1: [58, 3], t2: [42, 5] },
        c: {},
        p: { t1: [83, 3] },
      }),
      't1',
    );
    expect(types.map(({ name }) => name)).toEqual(['Medium Laser', 'PPC']);
    expect(types[0]).toMatchObject({
      here: 1,
      inReach: 2,
      elsewhere: [{ targetId: 't2', count: 1 }],
    });
    expect(types[1]).toMatchObject({ here: 0, inReach: 1, elsewhere: [] });
  });

  it('shows every chance of the type: a range when they differ', () => {
    expect(spread([72, 72])).toBe('72');
    expect(spread([72, 58, 83])).toBe('58–83');
    expect(spread([])).toBeUndefined();
  });
});

describe('which mount + and − take', () => {
  const at = (chances: Record<string, number>) =>
    reach(
      Object.fromEntries(
        Object.entries(chances).map(([id, chance]) => [
          id,
          { t1: [chance, 3] as const },
        ]),
      ),
    );
  const type = (rows: IWeaponPaletteRow[], table: IMenuReach) =>
    weaponTypes(rows, table, 't1')[0];

  it('+ takes the free mount with the best chance, the first on a tie', () => {
    expect(
      moreMount(type(lasers, at({ a: 58, b: 72, c: 72 })))?.row.weaponId,
    ).toBe('b');
  });

  it('+ prefers a worse free mount to a better one aimed elsewhere', () => {
    const rows = [row('a', 'Medium Laser', 't2'), lasers[1]];
    expect(moreMount(type(rows, at({ a: 83, b: 42 })))?.row.weaponId).toBe('b');
  });

  it('+ moves one from the other enemy when none is free, then stops', () => {
    const rows = [
      row('a', 'Medium Laser', 't1'),
      row('b', 'Medium Laser', 't2'),
    ];
    expect(moreMount(type(rows, at({ a: 72, b: 72 })))?.row.weaponId).toBe('b');
    expect(moreMount(type(rows, at({ a: 72 })))).toBeUndefined();
  });

  it('− takes the worst chance at this enemy, the last on a tie', () => {
    const here = ['a', 'b', 'c'].map((id) => row(id, 'Medium Laser', 't1'));
    expect(
      lessMount(type(here, at({ a: 72, b: 58, c: 72 })))?.row.weaponId,
    ).toBe('b');
    expect(
      lessMount(type(here, at({ a: 72, b: 72, c: 72 })))?.row.weaponId,
    ).toBe('c');
  });

  it('− takes a mount that can no longer hit before any other', () => {
    const here = ['a', 'b'].map((id) => row(id, 'Medium Laser', 't1'));
    expect(lessMount(type(here, at({ b: 28 })))?.row.weaponId).toBe('a');
  });

  it('− has nothing to take from another enemy', () => {
    expect(
      lessMount(type([row('a', 'Medium Laser', 't2')], at({ a: 72 }))),
    ).toBeUndefined();
  });
});
