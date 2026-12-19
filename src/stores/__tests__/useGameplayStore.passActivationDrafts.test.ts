import { GameEngine } from '@/engine/GameEngine';
import { Facing, GamePhase, GameSide } from '@/types/gameplay';
import { turnUnit } from '@/utils/gameplay/__tests__/sequencedRoster';
import { getActivePhaseUnitId } from '@/utils/gameplay/gameSessionActivation';
import { pendingInitiativeWinner } from '@/utils/gameplay/turnSequence';

import { useGameplayStore } from '../useGameplayStore';
import { INITIAL_ATTACK_INTENT_STATE } from '../useGameplayStore.attackIntent';
import { INITIAL_MOVEMENT_INTENT_STATE } from '../useGameplayStore.movementIntent';
import { usePhysicalAttackPlanStore } from '../useGameplayStore.physicalAttackPlan';

// @spec openspec/changes/version-battle-turn-sequence/specs/tactical-map-interface/spec.md
const store = useGameplayStore.getState;

/** Sequenced match at Movement with `p1` as the active player activation. */
function setupAtMovement() {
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
  store().handleAction('begin-round');
  const winner = pendingInitiativeWinner(host.getSession());
  store().handleAction('choose-order', {
    firstMover:
      winner === GameSide.Player ? GameSide.Player : GameSide.Opponent,
  });
  if (winner === GameSide.Opponent) store().runAITurn();
  expect(host.getState().phase).toBe(GamePhase.Movement);
  expect(getActivePhaseUnitId(host.getSession())).toBe('p1');
  return host;
}

function select(unitId: string | null) {
  useGameplayStore.setState((s) => ({
    ui: { ...s.ui, selectedUnitId: unitId },
  }));
}

/** Seed posture, attack, twist and physical drafts after selection settles. */
function seedDrafts() {
  useGameplayStore.setState((s) => ({
    movementIntent: { items: [{ kind: 'posture' } as never], lockedMode: null },
    attackIntent: {
      focusedTargetId: 'o1',
      assignments: [{ weaponId: 'w1', targetId: 'o1' } as never],
      composedTwist: Facing.Northeast,
    },
    attackPlan: {
      targetUnitId: 'o1',
      selectedWeapons: ['w1'],
      weaponModeError: null,
    },
    ui: { ...s.ui, targetUnitId: 'o1', queuedWeaponIds: ['w1'] },
  }));
  usePhysicalAttackPlanStore.setState({
    physicalAttackPlan: {
      targetUnitId: 'o1',
      attackType: 'kick' as never,
      limb: null,
      twoHandedZweihander: false,
    },
  });
}

function expectDraftsCleared() {
  expect(store().movementIntent).toEqual(INITIAL_MOVEMENT_INTENT_STATE);
  expect(store().attackIntent).toEqual(INITIAL_ATTACK_INTENT_STATE);
  expect(store().attackPlan.targetUnitId).toBeNull();
  expect(store().ui.queuedWeaponIds).toEqual([]);
  expect(
    usePhysicalAttackPlanStore.getState().physicalAttackPlan.targetUnitId,
  ).toBeNull();
}

afterEach(() => {
  store().reset();
  usePhysicalAttackPlanStore.getState().clearPhysicalAttackPlan();
});

it.each([
  ['the passing unit selected', 'p1'],
  ['no unit selected', null],
])(
  'a successful pass with %s carries no draft into the next activation',
  (_label, selected) => {
    const host = setupAtMovement();
    select(selected);
    seedDrafts();
    store().handleAction('pass-activation', { unitId: 'p1' });
    expect(getActivePhaseUnitId(host.getSession())).not.toBe('p1');
    expect(store().session).toBe(host.getSession());
    expectDraftsCleared();
  },
);

it('a rejected pass for a selected inactive unit keeps the drafts and the session', () => {
  const host = setupAtMovement();
  select('p2');
  seedDrafts();
  const before = store().session;
  store().handleAction('pass-activation', { unitId: 'p2' });
  expect(store().session).toBe(before);
  expect(getActivePhaseUnitId(host.getSession())).toBe('p1');
  expect(store().ui.selectedUnitId).toBe('p2');
  expect(store().attackIntent.composedTwist).toBe(Facing.Northeast);
  expect(store().attackIntent.assignments).toHaveLength(1);
  expect(store().movementIntent.items).toHaveLength(1);
  expect(store().ui.queuedWeaponIds).toEqual(['w1']);
  expect(
    usePhysicalAttackPlanStore.getState().physicalAttackPlan.targetUnitId,
  ).toBe('o1');
});
