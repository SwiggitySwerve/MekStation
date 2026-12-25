/**
 * A published spheroid in battle: which guns the session, the forecast and the
 * computer let it fire, and a battle between two of them stored and rebuilt.
 */
import { intentWeaponGeometry } from '@/lib/battle-session/planning/attackIntent.derive';
import { GameEventType, GameSide } from '@/types/gameplay';

import { adapted } from './catalogBattle';
import { overflown } from './strafing.test-helpers';

const SHUTTLE = 'aerospace/DropShuttle K-1C';

/** The weapon phase after the shuttle drifted over the foe at altitude 3. */
const aloft = () =>
  overflown(
    3,
    { foe: { q: 0, r: 4 }, friend: { q: 5, r: 0 }, far: { q: 0, r: -7 } },
    { flier: SHUTTLE },
  );

const guns = adapted(SHUTTLE, GameSide.Player, 'x').weapons;

it.each(guns.map(({ id, location }) => [location ?? '', id] as const))(
  'its %s gun strikes below only from the aft (%s)',
  (location, weaponId) => {
    const session = aloft();
    const before = session.getSession().events.length;
    session.applyAttack('fighter', 'foe', [weaponId]);
    const said = session.getSession().events.slice(before);
    const { units } = session.getSession().currentState;
    const { weaponRuleBlockedReason } = intentWeaponGeometry(
      'fighter',
      units.fighter!,
      session.getSession().units,
    ).forTarget(units.foe!);
    const aft = location.toUpperCase() === 'AFT';

    expect(said[0]?.type).toBe(
      aft ? GameEventType.AttackDeclared : GameEventType.AttackInvalid,
    );
    expect(weaponRuleBlockedReason({ id: weaponId, location } as never)).toBe(
      aft ? undefined : 'Only its aft guns reach a lower target',
    );
  },
);

it('the computer fires only the aft gun at whom it flew over', () => {
  const session = aloft();
  const before = session.getSession().events.length;
  session.runAITurn(session.getSession().currentState.units.fighter!.side);
  const fired = session
    .getSession()
    .events.slice(before)
    .filter(
      ({ type, actorId }) =>
        type === GameEventType.AttackDeclared && actorId === 'fighter',
    )
    .flatMap(({ payload }) => (payload as { weapons: string[] }).weapons);
  const aft = guns.filter(({ location }) => /^aft$/i.test(location ?? ''));
  expect(fired).toEqual(aft.map(({ id }) => id));
});
