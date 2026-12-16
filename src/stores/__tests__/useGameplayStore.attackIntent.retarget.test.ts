/**
 * Target-first focus through the real store: after the first enemy click
 * moves the interaction to SelectWeapons, a click on a second valid enemy
 * refocuses the composer so the next weapon toggle assigns against it.
 * Clicks never commit, earlier assignments keep their target, and the first
 * target stays primary. A click on an enemy that is not a valid target, or
 * that fog hides from the viewer, changes nothing, so it discloses nothing.
 *
 * @spec openspec/specs/tactical-attack-intent/spec.md
 */
import { afterEach, describe, expect, it } from '@jest/globals';

import type { InteractiveSession } from '@/engine/GameEngine';
import type { IGameSession, IWeaponStatus } from '@/types/gameplay';

import { createRecoveredGridFromSession } from '@/engine/InteractiveSession.recovery';
import { Facing, GamePhase, GameSide } from '@/types/gameplay';
import { createGameSession } from '@/utils/gameplay/gameSession';
import { baseGameUnit } from '@/utils/gameplay/gameState/__tests__/initialization.combatState.fixtures';

import { useGameplayStore } from '../useGameplayStore';
import {
  INITIAL_ATTACK_INTENT_STATE,
  selectPrimaryTargetId,
  selectSecondaryTargetIds,
} from '../useGameplayStore.attackIntent';
import { InteractivePhase } from '../useGameplayStore.helpers';

const POSITIONS = {
  own: { q: 0, r: 0 },
  enemyA: { q: 1, r: 0 },
  enemyB: { q: 2, r: 0 },
  // Within weapon range but three hexes out: beyond sensor range 2.
  fogged: { q: 3, r: 0 },
  // Six hexes out: beyond every weapon's long range of three.
  invalid: { q: -6, r: 0 },
} as const;

function laser(id: string): IWeaponStatus {
  return {
    id,
    name: 'Short Laser',
    location: 'right_arm',
    heat: 8,
    damage: 8,
    destroyed: false,
    firedThisTurn: false,
    ranges: { short: 1, medium: 2, long: 3 },
  };
}

function encounter(fogOfWar: boolean): IGameSession {
  const base = createGameSession(
    {
      mapRadius: 6,
      turnLimit: 0,
      optionalRules: [],
      victoryConditions: [],
      fogOfWar,
    },
    [
      baseGameUnit({ id: 'own' }),
      ...(['enemyA', 'enemyB', 'fogged', 'invalid'] as const).map((id) =>
        baseGameUnit({ id, name: id, side: GameSide.Opponent }),
      ),
    ],
  );
  const units = Object.fromEntries(
    Object.entries(base.currentState.units).map(([id, unit]) => [
      id,
      {
        ...unit,
        position: POSITIONS[id as keyof typeof POSITIONS],
        facing: id === 'own' ? Facing.Southeast : Facing.North,
        ...(id === 'own' ? { sensorRange: 2 } : {}),
      },
    ]),
  ) as IGameSession['currentState']['units'];
  return {
    ...base,
    currentState: {
      ...base.currentState,
      phase: GamePhase.WeaponAttack,
      units,
    },
  };
}

/** Records every session method other than the read accessors. */
function interactiveSessionFor(session: IGameSession): {
  readonly interactiveSession: InteractiveSession;
  readonly mutatingCalls: string[];
} {
  const mutatingCalls: string[] = [];
  const reads: Record<string, unknown> = {
    getGrid: () => createRecoveredGridFromSession(session),
    getState: () => session.currentState,
    getSession: () => session,
  };
  const interactiveSession = new Proxy(
    {},
    {
      get: (_target, property) => {
        if (typeof property !== 'string') return undefined;
        if (property in reads) return reads[property];
        return () => {
          mutatingCalls.push(property);
        };
      },
    },
  ) as InteractiveSession;
  return { interactiveSession, mutatingCalls };
}

function mount(fogOfWar: boolean): string[] {
  const session = encounter(fogOfWar);
  const { interactiveSession, mutatingCalls } = interactiveSessionFor(session);
  useGameplayStore.getState().reset();
  useGameplayStore.setState({
    session,
    interactiveSession,
    interactivePhase: InteractivePhase.SelectUnit,
    unitWeapons: { own: ['w1', 'w2', 'w3'].map(laser) },
    attackIntent: INITIAL_ATTACK_INTENT_STATE,
  });
  return mutatingCalls;
}

const click = (unitId: string) =>
  useGameplayStore.getState().handleInteractiveTokenClick(unitId);
const toggle = (weaponId: string) =>
  useGameplayStore.getState().toggleWeaponAssignment(weaponId);

/** Attacker, then enemy A with two weapons: the shared opening. */
function assignTwoToEnemyA(): void {
  click('own');
  click('enemyA');
  toggle('w1');
  toggle('w2');
}

afterEach(() => {
  useGameplayStore.getState().reset();
});

describe('target-first focus across two enemies (real store clicks)', () => {
  it('A, assign, B, assign keeps A primary and assigns the third weapon to B', () => {
    const mutatingCalls = mount(false);

    assignTwoToEnemyA();
    expect(useGameplayStore.getState().interactivePhase).toBe(
      InteractivePhase.SelectWeapons,
    );

    click('enemyB');
    toggle('w3');

    const state = useGameplayStore.getState();
    expect(state.attackIntent.focusedTargetId).toBe('enemyB');
    expect(state.attackIntent.assignments).toEqual([
      { weaponId: 'w1', targetId: 'enemyA' },
      { weaponId: 'w2', targetId: 'enemyA' },
      { weaponId: 'w3', targetId: 'enemyB' },
    ]);
    expect(selectPrimaryTargetId(state.attackIntent)).toBe('enemyA');
    expect(selectSecondaryTargetIds(state.attackIntent)).toEqual(['enemyB']);
    expect(state.attackPlan.targetUnitId).toBe('enemyB');
    expect(state.interactivePhase).toBe(InteractivePhase.SelectWeapons);
    expect(mutatingCalls).toEqual([]);
  });

  it.each([
    ['an invalid target', 'invalid', false],
    ['a fog-hidden target', 'fogged', true],
  ])('a second click on %s changes nothing', (_label, unitId, fogOfWar) => {
    const mutatingCalls = mount(fogOfWar);
    assignTwoToEnemyA();
    const before = useGameplayStore.getState();

    click(unitId);

    const after = useGameplayStore.getState();
    expect(after.attackIntent).toBe(before.attackIntent);
    expect(after.attackPlan).toBe(before.attackPlan);
    expect(after.ui).toBe(before.ui);
    expect(after.interactivePhase).toBe(before.interactivePhase);
    expect(after.validTargetIds).toBe(before.validTargetIds);
    expect(after.hitChance).toBe(before.hitChance);
    expect(mutatingCalls).toEqual([]);
  });

  it('the fogged enemy is in weapon range, so only fog keeps it out', () => {
    mount(false);
    assignTwoToEnemyA();

    click('fogged');

    expect(useGameplayStore.getState().attackIntent.focusedTargetId).toBe(
      'fogged',
    );
  });

  it('clicking the locked target again still clears the plan (legacy)', () => {
    mount(false);
    assignTwoToEnemyA();

    click('enemyA');

    const state = useGameplayStore.getState();
    expect(state.attackPlan.targetUnitId).toBeNull();
    expect(state.interactivePhase).toBe(InteractivePhase.SelectTarget);
  });
});

describe('first focus and refocus share one focus owner (real store clicks)', () => {
  it('a first click on a valid enemy focuses it and locks the legacy plan', () => {
    const mutatingCalls = mount(false);
    click('own');

    click('enemyA');

    const state = useGameplayStore.getState();
    expect(state.attackIntent.focusedTargetId).toBe('enemyA');
    expect(state.attackPlan.targetUnitId).toBe('enemyA');
    expect(state.ui.targetUnitId).toBe('enemyA');
    expect(state.interactivePhase).toBe(InteractivePhase.SelectWeapons);
    expect(mutatingCalls).toEqual([]);
  });

  it('a first click on a visible invalid enemy focuses it but the legacy plan never accepts it', () => {
    const mutatingCalls = mount(false);
    click('own');

    click('invalid');

    const state = useGameplayStore.getState();
    expect(state.attackIntent.focusedTargetId).toBe('invalid');
    expect(state.validTargetIds).not.toContain('invalid');
    expect(state.attackPlan.targetUnitId).toBeNull();
    expect(state.ui.targetUnitId).toBeNull();
    expect(state.interactivePhase).toBe(InteractivePhase.SelectTarget);
    expect(mutatingCalls).toEqual([]);
  });

  it('A, B, A refocuses A while the legacy plan follows each click and A keeps its weapons', () => {
    const mutatingCalls = mount(false);
    assignTwoToEnemyA();

    click('enemyB');
    expect(useGameplayStore.getState().attackPlan.targetUnitId).toBe('enemyB');
    toggle('w3');

    click('enemyA');

    const state = useGameplayStore.getState();
    expect(state.attackIntent.focusedTargetId).toBe('enemyA');
    expect(state.attackPlan.targetUnitId).toBe('enemyA');
    expect(state.ui.targetUnitId).toBe('enemyA');
    expect(state.interactivePhase).toBe(InteractivePhase.SelectWeapons);
    expect(state.attackIntent.assignments).toEqual([
      { weaponId: 'w1', targetId: 'enemyA' },
      { weaponId: 'w2', targetId: 'enemyA' },
      { weaponId: 'w3', targetId: 'enemyB' },
    ]);
    expect(selectPrimaryTargetId(state.attackIntent)).toBe('enemyA');
    expect(mutatingCalls).toEqual([]);
  });
});

describe('fog guards the first focus too (real store clicks)', () => {
  it('a first click on a fog-hidden enemy changes nothing', () => {
    const mutatingCalls = mount(true);
    click('own');
    const before = useGameplayStore.getState();

    click('fogged');

    const after = useGameplayStore.getState();
    expect(after.attackIntent).toBe(before.attackIntent);
    expect(after.attackIntent.focusedTargetId).toBeNull();
    expect(after.attackPlan).toBe(before.attackPlan);
    expect(after.ui).toBe(before.ui);
    expect(after.interactivePhase).toBe(InteractivePhase.SelectTarget);
    expect(after.validTargetIds).toBe(before.validTargetIds);
    expect(mutatingCalls).toEqual([]);
  });

  it('with fog on, a first click on a visible enemy still focuses it', () => {
    mount(true);
    click('own');

    click('enemyA');

    const state = useGameplayStore.getState();
    expect(state.attackIntent.focusedTargetId).toBe('enemyA');
    expect(state.attackPlan.targetUnitId).toBe('enemyA');
  });
});
