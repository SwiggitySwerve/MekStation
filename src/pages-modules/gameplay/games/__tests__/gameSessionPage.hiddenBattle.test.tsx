/** A battle with hidden information on its page: nothing unseen is on it. */
import '@/lib/p2p/localBattleHost';
import '@testing-library/jest-dom';
import { act, cleanup, render, waitFor } from '@testing-library/react';

import { hiddenBattle } from '@/lib/battle-session/fogView/__tests__/fogBattle.test-helpers';
import GameSessionPage from '@/pages-modules/gameplay/games/GameSessionPage';
import { useAnimationQueue } from '@/stores/useAnimationQueue';
import { useGameplayStore } from '@/stores/useGameplayStore';
import { GameEventType, GamePhase, GameSide } from '@/types/gameplay';
import { pendingInitiativeWinner } from '@/utils/gameplay/turnSequence';

const mockRouter = {
  query: { id: 'hidden' },
  asPath: '/gameplay/games/hidden',
  push: jest.fn(),
  replace: jest.fn(),
};
jest.mock('next/router', () => ({ useRouter: () => mockRouter }));
jest.mock('@/pages-modules/gameplay/games/GameSessionPage.lifecycle', () => ({
  ...jest.requireActual(
    '@/pages-modules/gameplay/games/GameSessionPage.lifecycle',
  ),
  useGameSessionLifecycle: jest.fn(),
}));
jest.mock('@/hooks/useP2PCommandGate', () => ({
  useP2PCommandGate: () => undefined,
}));

const store = useGameplayStore.getState;
const REDS = ['red-1', 'red-2'];

afterEach(() => {
  cleanup();
  store().reset();
  useAnimationQueue.getState().reset();
});

it('lets unseen enemies act, also one after another, and goes on', async () => {
  const battle = hiddenBattle('exact', 1);
  battle.advancePhase();
  battle.advancePhase(GameSide.Opponent);
  store().setInteractiveSession(battle);
  const { container } = render(<GameSessionPage />);

  await waitFor(() => expect(battle.getActiveUnitId()).toBe('blue-1'));
  act(() => store().handleAction('pass-activation', { unitId: 'blue-1' }));
  // The second enemy moves, the page goes on, and the first one shoots.
  await waitFor(() =>
    expect(battle.getState().phase).toBe(GamePhase.WeaponAttack),
  );
  await waitFor(() => expect(battle.getActiveUnitId()).toBe('blue-1'));
  act(() => store().handleAction('pass-activation', { unitId: 'blue-1' }));
  await waitFor(() =>
    expect(battle.getState().phase).not.toBe(GamePhase.WeaponAttack),
  );

  const acted = battle
    .getSession()
    .events.flatMap(({ type, payload }) =>
      type === GameEventType.MovementLocked ||
      type === GameEventType.AttackLocked
        ? [(payload as { unitId: string }).unitId]
        : [],
    );
  expect(acted).toEqual([
    'red-1',
    'blue-1',
    'red-2',
    'red-1',
    'blue-1',
    'red-2',
  ]);
  expect(container.innerHTML).toContain('blue-1');
  for (const id of REDS) {
    expect(container.innerHTML).not.toContain(id);
    expect(JSON.stringify(store())).not.toContain(id);
  }
});

it('learns a unit and its record sheet only with the player', () => {
  const battle = hiddenBattle();
  store().setInteractiveSession(battle);
  let found = 0;
  for (let steps = 0; steps < 2000 && !battle.isGameOver(); steps++) {
    const { session, interactiveSession, maxArmor, unitWeapons } = store();
    if (!session || !interactiveSession) throw new Error('No battle');
    const { fogView } = session.currentState;
    for (const id of REDS) {
      const contact = fogView?.contacts[id];
      const known = contact?.seen === true && contact.detail === 'exact';
      if (known) found++;
      expect(id in unitWeapons).toBe(known);
      if (!contact) expect(id in maxArmor).toBe(false);
    }
    const winner = pendingInitiativeWinner(session);
    if (fogView?.activeSide === GameSide.Opponent) store().runAITurn();
    else {
      if (winner) interactiveSession.advancePhase(winner);
      else if (fogView?.activeSide)
        interactiveSession.runAITurn(GameSide.Player);
      else {
        interactiveSession.advancePhase();
      }
      store().setSession(interactiveSession.getSession());
    }
  }
  expect(battle.isGameOver()).toBe(true);
  expect(found).toBeGreaterThan(0);
});
