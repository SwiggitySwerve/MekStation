/**
 * A refused physical commit must not report success.
 *
 * In sequenced play the engine refuses an illegal physical declaration by
 * leaving the session unchanged (no event). Before this fix
 * `commitPhysicalAttack` cleared the draft and returned that unchanged
 * session, so the panel announced "Declared ..." although nothing was
 * declared. A refusal now returns `null` and keeps the draft editable.
 *
 * @spec openspec/changes/version-battle-turn-sequence/specs/tactical-map-interface/spec.md
 */
import {
  applyPhysicalAttackCommitResult,
  commitPhysicalAttackSelection,
} from '@/components/gameplay/PhysicalAttackPanel.commit';
import { GameEngine } from '@/engine/GameEngine';
import { usePhysicalAttackPlanStore } from '@/stores/useGameplayStore.combatFlows';
import { classifyPhysicalCommit } from '@/stores/useGameplayStore.physicalAttackPlan';
import { GamePhase, GameSide, type IGameUnit } from '@/types/gameplay';
import { turnUnit } from '@/utils/gameplay/__tests__/sequencedRoster';
import {
  createPhysicalAttackDeclaredEvent,
  createPhysicalAttackLockedEvent,
} from '@/utils/gameplay/gameEvents';
import { getActivePhaseUnitId } from '@/utils/gameplay/gameSessionActivation';
import { appendEvent } from '@/utils/gameplay/gameSessionEvents';

function sequencedSessionInPhysicalPhase() {
  const units: IGameUnit[] = ['p1', 'p2', 'o1', 'o2'].map((id) => turnUnit(id));
  const host = new GameEngine({
    sequencedTurns: true,
    mapRadius: 6,
    turnLimit: 10,
    seed: 987,
  }).createInteractiveSession([], [], units);
  host.advancePhase();
  host.advancePhase(GameSide.Opponent);
  for (const phase of [GamePhase.Movement, GamePhase.WeaponAttack]) {
    expect(host.getState().phase).toBe(phase);
    let active = getActivePhaseUnitId(host.getSession());
    while (active) {
      host.passActivation(active);
      active = getActivePhaseUnitId(host.getSession());
    }
    host.advancePhase();
  }
  expect(host.getState().phase).toBe(GamePhase.PhysicalAttack);
  return host;
}

describe('commitPhysicalAttack refusal (sequenced v4)', () => {
  beforeEach(() => {
    usePhysicalAttackPlanStore.getState().clearPhysicalAttackPlan();
  });

  it('returns null and keeps the draft when the engine refuses the declaration', () => {
    const host = sequencedSessionInPhysicalPhase();
    const before = host.getSession();
    const store = usePhysicalAttackPlanStore.getState();
    store.setPhysicalAttackTarget('o1');
    store.setPhysicalAttackType('punch', 'rightArm');
    const draft = usePhysicalAttackPlanStore.getState().physicalAttackPlan;

    const result = usePhysicalAttackPlanStore.getState().commitPhysicalAttack({
      interactiveSession: host,
      attackerId: 'p1',
      attackerPiloting: 5,
    });

    expect(result).toBeNull();
    expect(host.getSession().events).toHaveLength(before.events.length);
    expect(usePhysicalAttackPlanStore.getState().physicalAttackPlan).toBe(
      draft,
    );
  });

  it('still returns the session and clears the draft when the engine records the commit', () => {
    const host = sequencedSessionInPhysicalPhase();
    const store = usePhysicalAttackPlanStore.getState();
    store.setPhysicalAttackTarget('o1');
    store.setPhysicalAttackType('punch', 'rightArm');
    const recorded = host.getSession();
    const appended = appendEvent(
      recorded,
      createPhysicalAttackDeclaredEvent(
        recorded.id,
        recorded.events.length,
        recorded.currentState.turn,
        'p1',
        'o1',
        'punch',
        8,
        'rightArm',
      ),
    );
    const fake = Object.assign(Object.create(host), {
      getSession: jest
        .fn()
        .mockReturnValueOnce(recorded)
        .mockReturnValue(appended),
      applyPhysicalAttack: jest.fn(),
    });

    const result = usePhysicalAttackPlanStore.getState().commitPhysicalAttack({
      interactiveSession: fake,
      attackerId: 'p1',
      attackerPiloting: 5,
    });

    expect(fake.applyPhysicalAttack).toHaveBeenCalledTimes(1);
    expect(result).toBe(appended);
    expect(
      usePhysicalAttackPlanStore.getState().physicalAttackPlan,
    ).toMatchObject({ targetUnitId: null, attackType: null });
  });
});

describe('physical panel commit refusal feedback', () => {
  beforeEach(() => {
    usePhysicalAttackPlanStore.getState().clearPhysicalAttackPlan();
  });

  it('reports a refusal instead of a declared summary and keeps the draft', () => {
    const host = sequencedSessionInPhysicalPhase();
    const session = host.getSession();
    const store = usePhysicalAttackPlanStore.getState();
    store.setPhysicalAttackTarget('o1');
    store.setPhysicalAttackType('kick', 'rightLeg');
    const draft = usePhysicalAttackPlanStore.getState().physicalAttackPlan;
    const target = {
      id: 'o1',
      carrierUnitId: 'o1',
      name: 'Enemy One',
      position: { q: 1, r: 0 },
    };

    const result = commitPhysicalAttackSelection({
      selected: {
        id: 'p1',
        unit: session.units.find((u) => u.id === 'p1')!,
        state: session.currentState.units['p1']!,
      },
      session,
      targetState: session.currentState.units['o1']!,
      physicalGrid: null,
      physicalAttackPlan: draft,
      interactiveSession: host,
      attackerTonnage: 50,
      commitPhysicalAttack: store.commitPhysicalAttack,
      meleeTargets: [target],
      selectedMeleeTarget: target,
    });

    expect(result.nextSession).toBeNull();
    expect(result.summary).toBeNull();
    expect(result.refusal).toMatch(/Kick .* vs Enemy One was not accepted/);
    expect(result.refusal).toMatch(/draft is kept/);
    expect(usePhysicalAttackPlanStore.getState().physicalAttackPlan).toBe(
      draft,
    );

    const setSession = jest.fn();
    const setSummary = jest.fn();
    const setRefusal = jest.fn();
    applyPhysicalAttackCommitResult(result, setSession, setSummary, setRefusal);
    expect(setSession).not.toHaveBeenCalled();
    expect(setSummary).not.toHaveBeenCalled();
    expect(setRefusal).toHaveBeenCalledWith(result.refusal);
  });
});

/**
 * Once the physical limit is spent, the engine answers a declaration with
 * only a `PhysicalAttackLocked` event (InteractiveSession.commands.ts,
 * `priorDeclarations >= allowedPhysicalAttacks`). That lock is authoritative
 * history, but no attack was declared.
 */
describe('physical commit that only locks the attacker', () => {
  beforeEach(() => {
    usePhysicalAttackPlanStore.getState().clearPhysicalAttackPlan();
  });

  function lockOnlyHost() {
    const host = sequencedSessionInPhysicalPhase();
    const before = host.getSession();
    const locked = appendEvent(
      before,
      createPhysicalAttackLockedEvent(
        before.id,
        before.events.length,
        before.currentState.turn,
        'p1',
      ),
    );
    const fake = Object.assign(Object.create(host), {
      getSession: jest.fn().mockReturnValue(before),
      applyPhysicalAttack: jest.fn(() => {
        fake.getSession.mockReturnValue(locked);
      }),
    });
    return { fake, before, locked };
  }

  it('keeps the authoritative lock, clears the stale draft and never reports a declaration', () => {
    const { fake, before, locked } = lockOnlyHost();
    const store = usePhysicalAttackPlanStore.getState();
    store.setPhysicalAttackTarget('o1');
    store.setPhysicalAttackType('kick', 'rightLeg');
    const draft = usePhysicalAttackPlanStore.getState().physicalAttackPlan;
    const target = {
      id: 'o1',
      carrierUnitId: 'o1',
      name: 'Enemy One',
      position: { q: 1, r: 0 },
    };

    const result = commitPhysicalAttackSelection({
      selected: {
        id: 'p1',
        unit: before.units.find((u) => u.id === 'p1')!,
        state: before.currentState.units['p1']!,
      },
      session: before,
      targetState: before.currentState.units['o1']!,
      physicalGrid: null,
      physicalAttackPlan: draft,
      interactiveSession: fake,
      attackerTonnage: 50,
      commitPhysicalAttack: store.commitPhysicalAttack,
      meleeTargets: [target],
      selectedMeleeTarget: target,
    });

    expect(fake.applyPhysicalAttack).toHaveBeenCalledTimes(1);
    expect(result.nextSession).toBe(locked);
    expect(result.summary).toBeNull();
    expect(result.refusal).toBeNull();
    expect(result.notice).toMatch(/Kick .* vs Enemy One was not declared/);
    expect(result.notice).toMatch(/no physical attacks left/);
    expect(
      usePhysicalAttackPlanStore.getState().physicalAttackPlan,
    ).toMatchObject({ targetUnitId: null, attackType: null });

    const setSession = jest.fn();
    const setSummary = jest.fn();
    const setRefusal = jest.fn();
    const setNotice = jest.fn();
    applyPhysicalAttackCommitResult(
      result,
      setSession,
      setSummary,
      setRefusal,
      setNotice,
    );
    expect(setSession).toHaveBeenCalledWith(locked);
    expect(setSummary).not.toHaveBeenCalled();
    expect(setRefusal).toHaveBeenCalledWith(null);
    expect(setNotice).toHaveBeenCalledWith(result.notice);
  });

  it('classifies session deltas by what the engine appended', () => {
    const { before, locked } = lockOnlyHost();
    expect(classifyPhysicalCommit(before, before, 'p1')).toBe('unchanged');
    expect(classifyPhysicalCommit(before, locked, 'p1')).toBe('locked');
    // A lock for a different unit is not this attacker's lock.
    expect(classifyPhysicalCommit(before, locked, 'p2')).toBe('rejected');
  });
});
