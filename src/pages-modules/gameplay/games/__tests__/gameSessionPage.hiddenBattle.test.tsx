/** A battle with hidden information on its page: nothing unseen is on it. */
import '@/lib/p2p/localBattleHost';
import '@testing-library/jest-dom';
import {
  act,
  cleanup,
  render,
  renderHook,
  waitFor,
} from '@testing-library/react';

import type { IGameSession } from '@/types/gameplay';

import { useFogRedactedEvents } from '@/components/gameplay/GameplayLayout.fogEvents';
import { usePhaseQueueProjection } from '@/hooks/gameplay/usePhaseQueueProjection';
import { hiddenBattle } from '@/lib/battle-session/fogView/__tests__/fogBattle.test-helpers';
import GameSessionPage from '@/pages-modules/gameplay/games/GameSessionPage';
import { useAnimationQueue } from '@/stores/useAnimationQueue';
import { useGameplayStore } from '@/stores/useGameplayStore';
import {
  Facing,
  GameEventType,
  GamePhase,
  GameSide,
  MovementType,
} from '@/types/gameplay';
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

type Hidden = ReturnType<typeof hiddenBattle>;

/** The computer plays both sides through the page's store, to the end. */
function playOut(battle: Hidden, look: () => void): void {
  store().setInteractiveSession(battle);
  for (let steps = 0; steps < 2000 && !battle.isGameOver(); steps++) {
    look();
    const { session, interactiveSession } = store();
    if (!session || !interactiveSession) throw new Error('No battle');
    const { fogView } = session.currentState;
    const winner = pendingInitiativeWinner(session);
    if (fogView?.activeSide === GameSide.Opponent) store().runAITurn();
    else {
      if (winner) interactiveSession.advancePhase(winner);
      else if (fogView?.activeSide)
        interactiveSession.runAITurn(GameSide.Player);
      else interactiveSession.advancePhase();
      store().setSession(interactiveSession.getSession());
    }
  }
  expect(battle.isGameOver()).toBe(true);
}

it('learns a unit and its record sheet only with the player', () => {
  let found = 0;
  playOut(hiddenBattle(), () => {
    const { session, maxArmor, unitWeapons } = store();
    for (const id of REDS) {
      const contact = session?.currentState.fogView?.contacts[id];
      const known = contact?.seen === true && contact.detail === 'exact';
      if (known) found++;
      expect(id in unitWeapons).toBe(known);
      if (!contact) expect(id in maxArmor).toBe(false);
    }
  });
  expect(found).toBeGreaterThan(0);
});

it.each(['contact', 'exact'] as const)(
  'waits for the same units as the battle itself, enemies known as "%s"',
  (detail) => {
    const battle = hiddenBattle(detail);
    const phases = new Set<string>();
    const waitingFor = (session: IGameSession) =>
      renderHook(() => usePhaseQueueProjection(session)).result.current;
    playOut(battle, () => {
      const shown = waitingFor(store().session!);
      const full = waitingFor(battle.getSession());
      const own = (unitId: string) => unitId.startsWith('blue');
      if (full.blockers.length > 0) phases.add(full.phase);
      expect(shown.unresolvedUnits.filter(own)).toEqual(
        full.unresolvedUnits.filter(own),
      );
      if (full.blockers.length === 0) expect(shown.blockers).toEqual([]);
    });
    expect([...phases].sort()).toEqual([
      'movement',
      'physical_attack',
      'weapon_attack',
    ]);
  },
);

/** The log as the page shows it. */
const logOf = (session: IGameSession) =>
  renderHook(() => useFogRedactedEvents(session, 'player', null)).result
    .current;

it.each(['contact', 'exact'] as const)(
  'refuses a move into an unseen enemy without saying why, at "%s"',
  (detail) => {
    const battle = hiddenBattle(detail);
    let refused = 0;
    playOut(battle, () => {
      const { session, interactiveSession } = store();
      const { phase, fogView, units } = session!.currentState;
      if (phase !== GamePhase.Movement || !fogView?.activeUnitId) return;
      const mover = fogView.activeUnitId;
      const unseen = REDS.find((id) => !fogView.contacts[id]?.seen);
      const enemy = unseen && battle.getState().units[unseen];
      if (!enemy || enemy.destroyed || units[mover]?.side !== GameSide.Player)
        return;
      interactiveSession!.applyMovement(
        mover,
        enemy.position,
        Facing.North,
        MovementType.Walk,
      );
      const after = interactiveSession!.getSession();
      const last = after.events.at(-1)!;
      if (last.type !== GameEventType.MovementInvalid) return;
      refused++;
      expect(JSON.stringify(logOf(after).at(-1))).not.toMatch(/occupied/i);
    });
    expect(refused).toBeGreaterThan(5);
  },
);

it('shows the whole log once the battle is over', () => {
  const battle = hiddenBattle();
  playOut(battle, () => {});
  expect(logOf(store().session!)).toEqual(battle.getSession().events);
});
