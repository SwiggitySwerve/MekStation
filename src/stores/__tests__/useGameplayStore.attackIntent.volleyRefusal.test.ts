/**
 * A refused composed volley through the real store and the real engine
 * volley action. The engine refuses a later group by appending only the
 * rejection: no declaration and no lock. The store adopts that session so
 * the rejection surfaces, and keeps the shooter, focus, twist and
 * assignments so a compact player can correct the draft and fire again.
 * An accepted volley still releases the selection.
 *
 * @spec openspec/changes/immersive-mobile-battle/specs/tactical-map-interface/spec.md
 * @spec openspec/changes/version-battle-turn-sequence/specs/game-engine-orchestration/spec.md
 */
import { afterEach, describe, expect, it } from '@jest/globals';

import type { InteractiveSession } from '@/engine/GameEngine';
import type { IVolleyGroup } from '@/engine/InteractiveSession.actions.attack';
import type { IWeapon } from '@/simulation/ai/types';
import type {
  IAttackDeclaredPayload,
  IAttackInvalidPayload,
  IAttackLockedPayload,
  IGameSession,
} from '@/types/gameplay';

import {
  buildWeaponAttackSession,
  makeGrid,
  makeMediumLaser,
} from '@/engine/__tests__/attackSessionFixtures';
import { applyInteractiveSessionVolley } from '@/engine/InteractiveSession.actions.attack';
import { Facing, GameEventType, GameSide } from '@/types/gameplay';
import { torsoTwist } from '@/utils/gameplay/gameSessionTorsoTwist';

import { useGameplayStore } from '../useGameplayStore';
import { INITIAL_ATTACK_INTENT_STATE } from '../useGameplayStore.attackIntent';
import { InteractivePhase } from '../useGameplayStore.helpers';

// Long range 4: e1 two hexes out is in range, e2 six hexes out is not.
const shortLaser = (id: string): IWeapon =>
  makeMediumLaser(id, { shortRange: 2, mediumRange: 3, longRange: 4 });
const weaponsByUnit = new Map<string, readonly IWeapon[]>([
  ['p1', [shortLaser('ml-1'), shortLaser('ml-2')]],
]);
const grid = makeGrid(8);

function encounter(): IGameSession {
  return buildWeaponAttackSession({
    units: [
      {
        id: 'p1',
        side: GameSide.Player,
        position: { q: 0, r: 0 },
        facing: Facing.North,
      },
      {
        id: 'e1',
        side: GameSide.Opponent,
        position: { q: 0, r: -2 },
        facing: Facing.South,
      },
      {
        id: 'e2',
        side: GameSide.Opponent,
        position: { q: 0, r: -6 },
        facing: Facing.South,
      },
    ],
  });
}

/** Backs the store with the real twist and volley session actions. */
function mount(): { readonly current: () => IGameSession } {
  let session = encounter();
  const interactiveSession = {
    getSession: () => session,
    getState: () => session.currentState,
    getGrid: () => grid,
    isGameOver: () => false,
    torsoTwist: (unitId: string, facing: Facing) => {
      session = torsoTwist(session, unitId, facing);
    },
    applyVolley: (attackerId: string, groups: readonly IVolleyGroup[]) => {
      session = applyInteractiveSessionVolley(
        { session, attackerId, weaponsByUnit, grid },
        groups,
      );
    },
  } as unknown as InteractiveSession;
  useGameplayStore.getState().reset();
  const { ui } = useGameplayStore.getState();
  useGameplayStore.setState({
    session,
    interactiveSession,
    interactivePhase: InteractivePhase.SelectWeapons,
    attackIntent: INITIAL_ATTACK_INTENT_STATE,
    ui: { ...ui, selectedUnitId: 'p1', targetUnitId: 'e2' },
  });
  return { current: () => session };
}

const store = () => useGameplayStore.getState();
function assign(targetId: string, weaponId: string): void {
  store().focusAttackTarget(targetId);
  store().toggleWeaponAssignment(weaponId);
}
function appended(before: IGameSession, after: IGameSession) {
  return after.events.slice(before.events.length);
}
function declarations(session: IGameSession): IAttackDeclaredPayload[] {
  return session.events
    .filter((event) => event.type === GameEventType.AttackDeclared)
    .map((event) => event.payload as IAttackDeclaredPayload);
}
function locks(session: IGameSession): IAttackLockedPayload[] {
  return session.events
    .filter((event) => event.type === GameEventType.AttackLocked)
    .map((event) => event.payload as IAttackLockedPayload)
    .filter((payload) => payload.unitId === 'p1');
}

afterEach(() => {
  useGameplayStore.getState().reset();
});

describe('composed volley refusal keeps a correctable draft', () => {
  it('a refused second target declares and locks nothing, then a corrected retry commits once', () => {
    const { current } = mount();
    assign('e1', 'ml-1');
    assign('e2', 'ml-2');
    store().setComposedTwist(Facing.Northeast);
    const draft = store().attackIntent;
    const uiBefore = store().ui;
    const before = current();

    store().commitComposedVolley();

    const refused = current();
    const added = appended(before, refused);
    expect(added.map((event) => event.type)).not.toContain(
      GameEventType.AttackDeclared,
    );
    expect(added.map((event) => event.type)).not.toContain(
      GameEventType.AttackLocked,
    );
    expect(
      added
        .filter((event) => event.type === GameEventType.AttackInvalid)
        .map((event) => (event.payload as IAttackInvalidPayload).targetId),
    ).toEqual(['e2']);

    // The store adopts the refused session so the rejection surfaces, and
    // keeps the whole draft and the shooter.
    let state = store();
    expect(state.session).toBe(refused);
    expect(state.ui.selectedUnitId).toBe('p1');
    expect(state.ui).toBe(uiBefore);
    expect(state.attackIntent).toBe(draft);
    expect(state.attackIntent.composedTwist).toBe(Facing.Northeast);
    expect(state.interactivePhase).toBe(InteractivePhase.SelectWeapons);

    // Correct the draft: move ml-2 onto the in-range target, then retry.
    assign('e1', 'ml-2');
    store().commitComposedVolley();

    const committed = current();
    const retryEvents = appended(refused, committed);
    expect(
      retryEvents.filter(
        (event) => event.type === GameEventType.AttackDeclared,
      ),
    ).toHaveLength(1);
    expect(declarations(committed)).toHaveLength(1);
    expect(declarations(committed)[0]).toMatchObject({
      targetId: 'e1',
      weapons: ['ml-1', 'ml-2'],
    });
    expect(locks(committed)).toHaveLength(1);
    expect(committed.currentState.units.p1.secondaryFacing).toBe(
      Facing.Northeast,
    );

    state = store();
    expect(state.session).toBe(committed);
    expect(state.ui.selectedUnitId).toBeNull();
    expect(state.attackIntent).toEqual(INITIAL_ATTACK_INTENT_STATE);
    expect(state.interactivePhase).toBe(InteractivePhase.SelectUnit);

    // A further Fire has no shooter, so it appends nothing.
    store().commitComposedVolley();
    expect(current()).toBe(committed);
  });

  it('an accepted volley still releases the selection and clears the draft', () => {
    const { current } = mount();
    assign('e1', 'ml-1');
    assign('e1', 'ml-2');
    const before = current();

    store().commitComposedVolley();

    const committed = current();
    expect(declarations(committed)).toHaveLength(1);
    expect(locks(committed)).toHaveLength(1);
    expect(appended(before, committed).length).toBeGreaterThan(0);
    const state = store();
    expect(state.session).toBe(committed);
    expect(state.ui.selectedUnitId).toBeNull();
    expect(state.ui.targetUnitId).toBeNull();
    expect(state.attackIntent).toEqual(INITIAL_ATTACK_INTENT_STATE);
    expect(state.interactivePhase).toBe(InteractivePhase.SelectUnit);
  });

  it('Hold Fire still locks with no declarations and releases the selection', () => {
    const { current } = mount();
    store().holdFire();

    const committed = current();
    expect(declarations(committed)).toHaveLength(0);
    expect(locks(committed)).toHaveLength(1);
    expect(store().ui.selectedUnitId).toBeNull();
    expect(store().interactivePhase).toBe(InteractivePhase.SelectUnit);
  });
});
