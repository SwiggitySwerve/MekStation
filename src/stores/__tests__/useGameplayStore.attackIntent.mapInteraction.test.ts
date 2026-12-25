/**
 * Selecting an attack target alone (change `attack-phase-intent-composer`)
 * must not leave a hit probability on screen. Uses a stubbed
 * InteractiveSession so the store logic is under test, not the engine.
 */

import type { InteractiveSession } from '@/engine/GameEngine';

import { GamePhase, GameSide } from '@/types/gameplay';

import { useGameplayStore } from '../useGameplayStore';
import { selectAttackTargetLogic } from '../useGameplayStore.interactions';

function makeInteractiveSessionStub(): InteractiveSession {
  return {
    getState: () => ({
      phase: GamePhase.WeaponAttack,
      units: {
        a1: { side: GameSide.Player, destroyed: false },
        t1: { side: GameSide.Opponent, destroyed: false },
      },
    }),
  } as unknown as InteractiveSession;
}

it('does not invent a hit probability when only the target has been selected', () => {
  type State = ReturnType<Parameters<typeof selectAttackTargetLogic>[1]>;
  const initial = useGameplayStore.getState();
  let state: State = {
    ...initial,
    interactiveSession: makeInteractiveSessionStub(),
    ui: { ...initial.ui, selectedUnitId: 'a1' },
    hitChance: 58,
  };
  const get: Parameters<typeof selectAttackTargetLogic>[1] = () => state;
  const set: Parameters<typeof selectAttackTargetLogic>[2] = (
    update: Partial<State> | ((current: State) => Partial<State>),
  ) => {
    state = {
      ...state,
      ...(typeof update === 'function' ? update(state) : update),
    };
  };
  selectAttackTargetLogic('t1', get, set);
  expect(state.hitChance).toBeNull();
  expect(state.attackPlan.targetUnitId).toBe('t1');
});
