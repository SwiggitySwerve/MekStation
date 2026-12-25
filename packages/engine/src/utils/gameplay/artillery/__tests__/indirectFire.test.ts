import {
  GameEventType,
  type IGameEvent,
  type IHexAttackResolvedPayload,
} from '@/types/gameplay';

import { artilleryWeapon } from '../artilleryWeapons';
import {
  adjustedFire,
  firesIndirectly,
  flightTurns,
  indirectReach,
  numberOnLanding,
} from '../indirectFire';

const arrow = artilleryWeapon('gun-1', 'Arrow IV')!;
const cruise = artilleryWeapon('gun-1', 'Cruise Missile/50')!;
const AIM = { q: 3, r: -4 };

const shot = (
  over: Partial<IHexAttackResolvedPayload>,
): Pick<IGameEvent, 'type' | 'payload'> => ({
  type: GameEventType.HexAttackResolved,
  payload: {
    attackerId: 'gun',
    hex: AIM,
    hit: false,
    firedTurn: 1,
    spotter: {},
    ...over,
  } as IHexAttackResolvedPayload,
});

const moved = (mpUsed: number) => ({
  type: GameEventType.MovementDeclared,
  payload: { unitId: 'gun', mpUsed },
});

const read = (...events: readonly unknown[]) =>
  adjustedFire(events as readonly IGameEvent[], 'gun', AIM);

describe('indirect artillery', () => {
  it('goes over the horizon beyond one map sheet, a cannon never', () => {
    const cannon = artilleryWeapon('gun-1', 'Sniper Cannon')!;
    expect(firesIndirectly(arrow, 17)).toBe(false);
    expect(firesIndirectly(arrow, 18)).toBe(true);
    expect(firesIndirectly(cannon, 18)).toBe(false);
  });

  it('reaches its map sheets, a tenth more with Oblique Artilleryman', () => {
    expect(indirectReach(arrow, [])).toBe(136);
    expect(indirectReach(arrow, ['oblique_artillery'])).toBe(150);
  });

  it('flies longer the farther it goes', () => {
    expect(
      [18, 136, 137, 255, 357, 442, 443].map((hexes) =>
        flightTurns(arrow, hexes),
      ),
    ).toEqual([1, 1, 2, 2, 3, 4, 5]);
    expect(
      [18, 84, 85, 170].map((hexes) => flightTurns(cruise, hexes)),
    ).toEqual([1, 1, 2, 3]);
  });

  it('corrects each miss that a friend saw at this hex', () => {
    expect(read(shot({}), shot({})).corrections).toBe(2);
    expect(read(shot({ spotter: undefined })).corrections).toBe(0);
    expect(read(shot({ hex: { q: 0, r: 0 } })).corrections).toBe(0);
    expect(read(shot({ attackerId: 'other' })).corrections).toBe(0);
    // A direct shot corrects nothing.
    expect(read(shot({ firedTurn: undefined })).corrections).toBe(0);
  });

  it('stays on a hex it has hit until the unit spends movement', () => {
    expect(read(shot({ hit: true }), moved(0)).zeroedIn).toBe(true);
    expect(read(shot({}), shot({ hit: true }), moved(1))).toMatchObject({
      zeroedIn: false,
      corrections: 0,
    });
  });

  it('counts the friend that watches the landing only for corrected fire', () => {
    const fired = {
      toHitNumber: 11,
      modifiers: [{ name: 'Gunnery', value: 11, source: 'base' as const }],
    };
    const spotter = { gunnery: 2, forwardObserver: true, commImplant: true };
    expect(numberOnLanding(fired, read(), spotter).toHitNumber).toBe(11);
    expect(numberOnLanding(fired, read(shot({})), spotter).toHitNumber).toBe(7);
  });
});
