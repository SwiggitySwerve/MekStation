/** Stealthed units cannot be a second target. MegaMek 48fcb2f64a1b,
 * Compute.java:2734-2739 (Total Warfare p. 142). */
import type { IAttackInvalidPayload } from '@/types/gameplay';

import { GameEventType } from '@/types/gameplay';

import { catalogBattle } from './catalogBattle';

const AWESOME = 'battlemechs/2-star-league/standard/Awesome AWS-8Q';
const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D';
const STEALTHED = 'battlemechs/4-clan-invasion/advanced/Archer ARC-7L';

/** Fire one PPC at each enemy, in this order, and list what was refused. */
function volley(order: readonly ('target' | 'foe')[]) {
  const { session, attacker } = catalogBattle(AWESOME, 9, STEALTHED, [], {
    foe: ATLAS,
  });
  const ppcs = attacker.weapons.filter(({ id }) => id.includes('ppc'));
  session.applyVolley(
    attacker.id,
    order.map((targetId, index) => ({
      targetId,
      weaponIds: [ppcs[index].id],
      modesByWeaponId: {},
    })),
  );
  const { events } = session.getSession();
  const payloads = (type: GameEventType) =>
    events.filter((event) => event.type === type).map((event) => event.payload);
  return {
    declared: payloads(GameEventType.AttackDeclared),
    refused: payloads(
      GameEventType.AttackInvalid,
    ) as readonly IAttackInvalidPayload[],
  };
}

describe('a unit with its stealth armor on', () => {
  it('cannot be a second target', () => {
    const { declared, refused } = volley(['foe', 'target']);

    expect(declared).toEqual([]);
    expect(refused).toMatchObject([
      {
        targetId: 'target',
        reason: 'InvalidTarget',
        details:
          'A unit with active stealth armor cannot be a secondary target',
      },
    ]);
  });

  it('can be the first target of several', () => {
    const { declared, refused } = volley(['target', 'foe']);

    expect(declared).toMatchObject([
      { targetId: 'target' },
      { targetId: 'foe' },
    ]);
    expect(refused).toEqual([]);
  });
});
