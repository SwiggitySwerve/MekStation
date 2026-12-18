import { GameEngine } from '@/engine/GameEngine';
import { InteractiveSession } from '@/engine/InteractiveSession';
import { GameEventType, GamePhase, GameSide } from '@/types/gameplay';
import { turnUnit } from '@/utils/gameplay/__tests__/sequencedRoster';
import { getActivePhaseUnitId } from '@/utils/gameplay/gameSessionActivation';
// @spec openspec/changes/version-battle-turn-sequence/specs/tactical-map-interface/spec.md
import {
  rollInitiative,
  hydrateGameSessionFromEvents,
} from '@/utils/gameplay/gameSessionCore';
import { pendingInitiativeWinner } from '@/utils/gameplay/turnSequence';

import { useGameplayStore } from '../useGameplayStore';

const store = useGameplayStore.getState;
function setup() {
  const host = new GameEngine({
    sequencedTurns: true,
    mapRadius: 6,
    turnLimit: 8,
    seed: 987,
  }).createInteractiveSession(
    [],
    [],
    ['p1', 'p2', 'o1', 'o2'].map((id) => turnUnit(id)),
  );
  store().setInteractiveSession(host);
  return host;
}
afterEach(() => store().reset());
it('stops at a roll, takes the winner’s choice once and passes one actor without skipping a phase', () => {
  const host = setup();
  store().handleAction('begin-round');
  const winner = pendingInitiativeWinner(host.getSession());
  expect(winner).not.toBeNull();
  const rolled = store().session;
  store().handleAction('begin-round');
  store().skipPhase();
  expect(store().session).toBe(rolled);
  if (winner === GameSide.Opponent) {
    store().handleAction('choose-order', { firstMover: GameSide.Opponent });
    expect(store().session).toBe(rolled);
    store().runAITurn();
  } else {
    store().handleAction('choose-order', { firstMover: GameSide.Player });
  }
  expect(host.getState().phase).toBe(GamePhase.Movement);
  expect(getActivePhaseUnitId(host.getSession())).toBe('p1');
  store().handleInteractiveTokenClick('p2');
  expect(store().ui.selectedUnitId).not.toBe('p2');
  store().handleAction('pass-activation', { unitId: 'p2' });
  store().advanceInteractivePhase();
  store().skipPhase();
  expect(getActivePhaseUnitId(host.getSession())).toBe('p1');
  for (const phase of [GamePhase.Movement, GamePhase.WeaponAttack]) {
    expect(host.getState().phase).toBe(phase);
    for (const id of ['p1', 'o1', 'p2', 'o2']) {
      expect(getActivePhaseUnitId(host.getSession())).toBe(id);
      if (id.startsWith('p'))
        store().handleAction('pass-activation', { unitId: id });
      else store().runAITurn(id);
      expect(store().session).toBe(host.getSession());
    }
    expect(getActivePhaseUnitId(host.getSession())).toBeNull();
    store().skipPhase();
  }
  expect(host.getState().phase).toBe(GamePhase.PhysicalAttack);
  expect(
    host
      .getSession()
      .events.filter((e) => e.type === GameEventType.InitiativeOrderSet),
  ).toHaveLength(1);
});
it.each([GameSide.Player, GameSide.Opponent])(
  'protects the %s decision even when recovered in the middle of initiative',
  (winner) => {
    const host = setup();
    const dice = winner === GameSide.Player ? [6, 6, 1, 1] : [1, 1, 6, 6];
    const rolled = rollInitiative(
      host.getSession(),
      undefined,
      () => dice.shift()!,
    );
    const session = hydrateGameSessionFromEvents(
      rolled.id,
      JSON.parse(JSON.stringify(rolled.events)),
    );
    const loaded = InteractiveSession.fromSession(session, () => {
      throw new Error('Unexpected dice draw');
    });
    store().setInteractiveSession(loaded);
    store().handleAction('choose-order', { firstMover: GameSide.Opponent });
    if (winner === GameSide.Opponent) {
      expect(pendingInitiativeWinner(loaded.getSession())).toBe(
        GameSide.Opponent,
      );
      store().runAITurn();
    }
    expect(loaded.getState().phase).toBe(GamePhase.Movement);
    expect(loaded.getState().firstMover).toBe(
      winner === GameSide.Player ? GameSide.Opponent : GameSide.Player,
    );
    const chosen = loaded.getSession();
    store().handleAction('choose-order', { firstMover: GameSide.Player });
    expect(loaded.getSession()).toBe(chosen);
  },
);
