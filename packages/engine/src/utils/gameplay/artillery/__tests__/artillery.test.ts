import type { IUnitGameState } from '@/types/gameplay';

import { hexDistance } from '@/utils/gameplay/hexMath';

import { artilleryWeapon, blastRadius } from '../artilleryWeapons';
import { scatterDistance, scatteredHex, shellBlast } from '../blast';
import { flakBlast, isInFlak } from '../flak';

const at = { q: 0, r: 0 };

describe('artilleryWeapon', () => {
  it.each([
    ['Arrow IV Launcher', 'piece', 20, 8],
    ['Arrow IV Launcher (Clan)', 'piece', 20, 9],
    ['Prototype Arrow IV', 'piece', 20, 8],
    ['Long Tom', 'piece', 25, 30],
    ['Primitive Prototype Long Tom Artillery', 'piece', 25, 30],
    ['Sniper', 'piece', 20, 18],
    ['Thumper', 'piece', 15, 21],
    ['Long Tom Cannon', 'cannon', 20, 0],
    ['Sniper Cannon', 'cannon', 10, 0],
    ['Thumper Cannon', 'cannon', 5, 0],
    ['Cruise Missile/120', 'cruise', 120, 150],
  ])('%s', (name, kind, damage, mapSheets) => {
    expect(artilleryWeapon('gun-1', name)).toMatchObject({
      kind,
      damage,
      mapSheets,
    });
  });

  it.each(['Sniper Rifle (Bolt Action)', 'LRM 20', 'Mech Mortar 8', 'AC/20'])(
    'is not %s',
    (name) => {
      // The unit's own name must not make a gun artillery.
      expect(artilleryWeapon('thumper-1', name)).toBeUndefined();
    },
  );
});

describe('shellBlast', () => {
  const shell = { damage: 25, falloff: 10 };
  const impact = (terrain: string, elevation: number) => ({
    coord: at,
    occupantId: null,
    terrain,
    elevation,
  });

  it('loses 10 with every hex and level on open ground', () => {
    const cells = shellBlast(shell, at, impact('clear', 2));
    const damageAt = (distance: number, level: number) => [
      ...new Set(
        cells
          .filter(
            (cell) =>
              hexDistance(cell.hex, at) === distance && cell.level === level,
          )
          .map(({ damage }) => damage),
      ),
    ];
    expect(damageAt(0, 2)).toEqual([25]);
    expect(damageAt(1, 2)).toEqual([15]);
    expect(damageAt(2, 2)).toEqual([5]);
    expect(damageAt(3, 2)).toEqual([]);
    expect(damageAt(0, 3)).toEqual([15]);
    expect(damageAt(0, 1)).toEqual([]);
    expect(blastRadius(shell)).toBe(2);
  });

  it('spreads up and down in a building', () => {
    const levels = shellBlast(shell, at, impact('building', 0))
      .filter(({ hex }) => hexDistance(hex, at) === 0)
      .map(({ level, damage }) => [level, damage]);
    expect(levels).toEqual([
      [0, 25],
      [1, 25],
      [2, 13],
      [-1, 25],
      [-2, 13],
    ]);
  });
});

describe('flakBlast', () => {
  const hex = { coord: at, occupantId: null, terrain: 'clear', elevation: 1 };
  const vtol = (altitude: number) =>
    ({
      id: 'vtol',
      position: at,
      destroyed: false,
      combatState: {
        kind: 'vehicle',
        state: { motionType: 'VTOL', altitude },
      },
    }) as unknown as IUnitGameState;
  const flak = { targetId: 'vtol', altitude: 3 };
  const shell = { damage: 20, falloff: 10 };

  it('reaches a VTOL, the levels around it and the next hexes', () => {
    const cells = flakBlast(shell, at, hex, flak);
    expect(
      cells
        .filter((cell) => hexDistance(cell.hex, at) === 0)
        .map(({ level, damage }) => [level, damage]),
    ).toEqual([
      [4, 20],
      [5, 10],
      [3, 10],
    ]);
    const ring = cells.filter((cell) => hexDistance(cell.hex, at) === 1);
    expect(ring).toHaveLength(6);
    for (const cell of ring)
      expect(cell).toMatchObject({ level: 4, damage: 10 });
    expect(isInFlak(vtol(3), hex, { level: 4 }, flak)).toBe(true);
    expect(isInFlak(vtol(2), hex, { level: 4 }, flak)).toBe(false);
    expect(isInFlak(vtol(0), hex, { level: 1 }, flak)).toBe(false);
  });

  it('reaches one hex at one altitude when aimed at an aircraft', () => {
    const aimed = { ...flak, aircraft: true as const };
    expect(flakBlast(shell, at, hex, aimed)).toEqual([
      expect.objectContaining({ hex: at, level: 3, damage: 20 }),
    ]);
    expect(isInFlak(vtol(3), hex, { level: 3 }, aimed)).toBe(false);
  });
});

describe('a miss', () => {
  it('drifts by its margin, two less for an oblique artilleryman', () => {
    expect(scatterDistance({ kind: 'piece' }, 5, false)).toBe(5);
    expect(scatterDistance({ kind: 'piece' }, 5, true)).toBe(3);
    expect(scatterDistance({ kind: 'piece' }, 1, true)).toBe(0);
    expect(scatterDistance({ kind: 'cannon' }, 5, true)).toBe(3);
    expect(scatterDistance({ kind: 'cannon' }, 2, false)).toBe(1);
  });

  it('goes one of six ways', () => {
    const landed = [1, 2, 3, 4, 5, 6].map((die) =>
      scatteredHex(at, 4, () => die),
    );
    expect(new Set(landed.map(({ q, r }) => `${q},${r}`)).size).toBe(6);
    for (const hex of landed) expect(hexDistance(at, hex)).toBe(4);
  });
});
