/** Several targets for a crew with a gunner of its own. MegaMek 48fcb2f64
 * prices the shots once all are declared (TWGameManager.java:11557-11583), so
 * a fourth target makes every one but the first secondary
 * (Compute.java:2700-2764). */
import type {
  IAttackDeclaredPayload,
  IAttackInvalidPayload,
} from '@/types/gameplay';

import { GameEventType } from '@/types/gameplay';

import { catalogBattle } from './catalogBattle';

const TRIPOD = 'battlemechs/6-dark-age/experimental/Ares ARS-V1 Zeus';
const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D';
const STEALTHED = 'battlemechs/4-clan-invasion/advanced/Archer ARC-7L';
const ENEMIES = ['target', 'foe', 'foe-2', 'foe-3'];

/** One long-range weapon at each of the first `count` enemies, in order. */
function volley(count: number, second = ATLAS) {
  const { session, attacker } = catalogBattle(TRIPOD, 9, ATLAS, [], {
    foe: [second, ATLAS, ATLAS],
  });
  const guns = attacker.weapons.filter(({ id }) => /er-ppc|lrm-5/.test(id));
  const from = session.getSession().events.length;
  session.applyVolley(
    attacker.id,
    ENEMIES.slice(0, count).map((targetId, index) => ({
      targetId,
      weaponIds: [guns[index].id],
      modesByWeaponId: {},
    })),
  );
  const events = session.getSession().events.slice(from);
  const payloads = <T>(wanted: GameEventType) =>
    events
      .filter(({ type }) => type === wanted)
      .map(({ payload }) => payload as T);
  return {
    refused: payloads<IAttackInvalidPayload>(GameEventType.AttackInvalid),
    secondary: payloads<IAttackDeclaredPayload>(
      GameEventType.AttackDeclared,
    ).map(({ modifiers, weaponAttacks }) =>
      (weaponAttacks?.[0]?.modifiers ?? modifiers).some(
        ({ name }) => name === 'Secondary Target',
      ),
    ),
  };
}

it('fires at three targets without a penalty', () => {
  expect(volley(3)).toEqual({ refused: [], secondary: [false, false, false] });
});

it('pays for all but the first of four', () => {
  expect(volley(4)).toEqual({
    refused: [],
    secondary: [false, true, true, true],
  });
});

it('may not make a stealthed unit one of four but as the first', () => {
  expect(volley(3, STEALTHED).refused).toEqual([]);
  expect(volley(4, STEALTHED).refused).toMatchObject([{ targetId: 'foe' }]);
});
