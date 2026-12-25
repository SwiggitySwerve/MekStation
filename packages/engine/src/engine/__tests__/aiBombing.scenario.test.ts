/** The computer loads bombs and dives on an enemy (MegaMek 48fcb2f64). */
import type {
  IHexAttackDeclaredPayload,
  IMovementDeclaredPayload,
} from '@/types/gameplay';

import { GameEventType, GameSide } from '@/types/gameplay';

import { chooseAIBombing, chooseAIBombs } from '../aiBombing';
import { overflown } from './strafing.test-helpers';

const FOE = { q: 0, r: 0 };
const PLACES = { foe: FOE, friend: { q: 1, r: 0 }, far: { q: -5, r: 0 } };
const bombs = { he: 3, cluster: 0 };

const chosen = (battle: ReturnType<typeof overflown>) =>
  chooseAIBombing(battle.getSession(), 'fighter', battle.getGrid());

it('drops everything on the enemy it flew over', () => {
  const battle = overflown(4, PLACES, { bombs });
  expect(chosen(battle)).toEqual({
    attackerId: 'fighter',
    bombing: 'dive-bomb',
    drops: [{ hex: FOE, ...bombs }],
  });
  battle.runAITurn(GameSide.Player);
  const [run] = battle
    .getSession()
    .events.filter(({ type }) => type === GameEventType.HexAttackDeclared);
  expect(
    (run?.payload as IHexAttackDeclaredPayload).weaponAttacks,
  ).toHaveLength(3);
});

it('keeps its bombs without an enemy below, too low, or with a friend there', () => {
  const away = { ...PLACES, foe: { q: 5, r: 0 } };
  expect(chosen(overflown(4, away, { bombs }))).toBeUndefined();
  expect(chosen(overflown(2, PLACES, { bombs }))).toBeUndefined();
  const mixed = { ...PLACES, friend: FOE };
  expect(chosen(overflown(4, mixed, { bombs }))).toBeUndefined();
  expect(chosen(overflown(4, PLACES))).toBeUndefined();
});

it('takes half a load aboard, before the first flight only', () => {
  const battle = overflown(4, PLACES);
  const session = battle.getSession();
  const { fighter, foe } = session.currentState.units;
  if (fighter?.combatState?.kind !== 'aero' || !foe)
    throw new Error('No plane');
  expect(chooseAIBombs(session, fighter)).toBeUndefined();
  expect(chooseAIBombs(session, foe)).toBeUndefined();
  const { flight: _flown, ...state } = fighter.combatState.state;
  // A Stuka has 5 safe thrust and keeps 3: room for 10, of which it takes 5.
  expect(
    chooseAIBombs(session, {
      ...fighter,
      combatState: { kind: 'aero', state },
    }),
  ).toEqual({ he: 5, cluster: 0 });
});

it('flies with them', () => {
  const battle = overflown(4, PLACES, { flyByComputer: true });
  const flown = battle
    .getSession()
    .events.filter(({ type }) => type === GameEventType.MovementDeclared)
    .map(({ payload }) => payload as IMovementDeclaredPayload)
    .find(({ unitId }) => unitId === 'fighter');
  expect(flown?.flight?.bombs).toEqual({ he: 5, cluster: 0 });
});
