/**
 * A phase change or a change of acting unit clears the physical-attack draft.
 * A refused skip keeps every draft.
 */

import type { InteractiveSession } from '@/engine/GameEngine';

import { useAnimationQueue } from '@/stores/useAnimationQueue';
import { useGameplayStore } from '@/stores/useGameplayStore';
import { usePhysicalAttackPlanStore } from '@/stores/useGameplayStore.physicalAttackPlan';
import {
  Facing,
  GamePhase,
  GameSide,
  GameStatus,
  LockState,
  MovementType,
  type IGameSession,
} from '@/types/gameplay';

const ATTACKER = 'unit-a';
const TARGET = 'enemy-1';

function buildSession(phase: GamePhase): IGameSession {
  const unit = (id: string, side: GameSide) => ({
    id,
    side,
    position: { q: 0, r: 0 },
    facing: Facing.North,
    heat: 0,
    movementThisTurn: MovementType.Stationary,
    hexesMovedThisTurn: 0,
    armor: {},
    structure: {},
    destroyedLocations: [],
    destroyedEquipment: [],
    ammo: {},
    pilotWounds: 0,
    pilotConscious: true,
    destroyed: false,
    // Everybody has acted, so the phase may end.
    lockState: LockState.Locked,
  });
  return {
    id: 'game-1',
    createdAt: '',
    updatedAt: '',
    config: {
      mapRadius: 5,
      turnLimit: 0,
      victoryConditions: [],
      optionalRules: [],
    },
    units: [],
    events: [],
    currentState: {
      gameId: 'game-1',
      status: GameStatus.Active,
      turn: 1,
      phase,
      activationIndex: 0,
      units: {
        [ATTACKER]: unit(ATTACKER, GameSide.Player),
        [TARGET]: unit(TARGET, GameSide.Opponent),
      },
      turnEvents: [],
    },
  } as unknown as IGameSession;
}

function installSession(options: { readonly reject?: boolean } = {}): void {
  let snapshot = buildSession(GamePhase.PhysicalAttack);
  const interactiveSession = {
    advancePhase: () => {
      if (options.reject) throw new Error('advance rejected');
      snapshot = {
        ...snapshot,
        currentState: { ...snapshot.currentState, phase: GamePhase.Heat },
      };
    },
    runAITurn: () => undefined,
    getSession: () => snapshot,
    getState: () => snapshot.currentState,
    isGameOver: () => false,
  } as unknown as InteractiveSession;
  useGameplayStore.setState({ interactiveSession, session: snapshot });
}

function stageDrafts(): void {
  useGameplayStore.getState().selectUnit(ATTACKER);
  useGameplayStore.getState().togglePlannedWeapon('laser');
  useGameplayStore.setState((state) => ({
    attackPlan: { ...state.attackPlan, targetUnitId: TARGET },
    ui: { ...state.ui, targetUnitId: TARGET },
  }));
  usePhysicalAttackPlanStore
    .getState()
    .stagePhysicalAttackCommand(TARGET, 'punch', 'rightArm');
}

describe('useGameplayStore skipPhase physical-attack plan', () => {
  beforeEach(() => {
    useGameplayStore.getState().reset();
    useAnimationQueue.getState().reset();
    usePhysicalAttackPlanStore.getState().clearPhysicalAttackPlan();
  });

  afterEach(() => {
    useGameplayStore.getState().reset();
    useAnimationQueue.getState().reset();
    usePhysicalAttackPlanStore.getState().clearPhysicalAttackPlan();
  });

  it.each(['skipPhase', 'advanceInteractivePhase', 'runAITurn'] as const)(
    'clears the staged physical target and forecast after %s',
    (action) => {
      installSession();
      stageDrafts();
      expect(
        usePhysicalAttackPlanStore.getState().physicalAttackPlan,
      ).toMatchObject({
        targetUnitId: TARGET,
        attackType: 'punch',
        limb: 'rightArm',
      });

      useGameplayStore.getState()[action]();

      expect(useGameplayStore.getState().session?.currentState.phase).toBe(
        GamePhase.Heat,
      );
      expect(usePhysicalAttackPlanStore.getState().physicalAttackPlan).toEqual({
        targetUnitId: null,
        attackType: null,
        limb: null,
        twoHandedZweihander: false,
      });
      // Matches the weapon composer, which the phase boundary already clears.
      expect(useGameplayStore.getState().attackPlan).toEqual({
        targetUnitId: null,
        selectedWeapons: [],
        weaponModeError: null,
      });
      expect(useGameplayStore.getState().ui.targetUnitId).toBeNull();
    },
  );

  it('preserves a same-context refresh and drops a draft when switching units', () => {
    installSession();
    stageDrafts();
    const draft = usePhysicalAttackPlanStore.getState().physicalAttackPlan;
    useGameplayStore.setState({
      session: buildSession(GamePhase.PhysicalAttack),
    });
    expect(usePhysicalAttackPlanStore.getState().physicalAttackPlan).toBe(
      draft,
    );
    useGameplayStore.getState().selectUnit(null);
    expect(
      usePhysicalAttackPlanStore.getState().physicalAttackPlan.targetUnitId,
    ).toBeNull();
  });

  it.each(['skipPhase', 'advanceInteractivePhase', 'runAITurn'] as const)(
    'keeps every draft when %s is rejected',
    (action) => {
      installSession({ reject: true });
      stageDrafts();
      const before = useGameplayStore.getState();
      const physicalBefore =
        usePhysicalAttackPlanStore.getState().physicalAttackPlan;

      expect(() => useGameplayStore.getState()[action]()).toThrow(
        'advance rejected',
      );

      const after = useGameplayStore.getState();
      expect(after.session?.currentState.phase).toBe(GamePhase.PhysicalAttack);
      expect(usePhysicalAttackPlanStore.getState().physicalAttackPlan).toBe(
        physicalBefore,
      );
      expect(after.attackPlan).toBe(before.attackPlan);
      expect(after.ui).toBe(before.ui);
    },
  );
});
