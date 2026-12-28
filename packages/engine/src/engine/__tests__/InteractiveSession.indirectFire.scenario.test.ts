/**
 * Scenario tests for the indirect-fire production wiring (PR-K5).
 *
 * Exercises `applyInteractiveSessionAttack` (which `InteractiveSession.applyAttack`
 * delegates to) with a cumulative-woods grid that blocks attacker LOS but leaves
 * the spotter with LOS to the target. Verifies:
 *
 *   1. POSITIVE — when a spotter has LOS, applyInteractiveSessionAttack
 *      pre-computes the indirect-fire resolution and threads it into
 *      declareAttack, emitting AttackDeclared with `'Indirect fire'` modifier
 *      + IndirectFireSpotterSelected with basis='los'.
 *   2. NEGATIVE — with no friendly spotter, this blocked, unmarked LRM shot
 *      is rejected as NoLineOfSight and locks nothing.
 *
 * Uses the pure-function path rather than the full InteractiveSession
 * instance to stay focused on the K5 wiring contract.
 */

import type {
  IIndirectFireForwardObserverPayload,
  IIndirectFireSpotterSelectedPayload,
} from '@/types/gameplay/IndirectFireInterfaces';

import { withUnitState } from '@/__tests__/helpers/sessionState';
import {
  GameEventType,
  MovementType,
  type IAttackDeclaredPayload,
  type IAttackInvalidPayload,
} from '@/types/gameplay';

import { applyInteractiveSessionAttack } from '../InteractiveSession.actions';
import {
  buildWeaponsMap,
  makeBlockedGrid,
  setupSessionAtWeaponAttack,
} from './indirectFireScenario.test-helpers';

// =============================================================================
// Tests
// =============================================================================

describe('applyInteractiveSessionAttack — indirect-fire wiring (PR-K5)', () => {
  it('NEGATIVE: invalid targets are not declaration-locked by the wrapper', () => {
    const session = setupSessionAtWeaponAttack(false);

    const result = applyInteractiveSessionAttack({
      session,
      weaponsByUnit: buildWeaponsMap(),
      attackerId: 'a1',
      targetId: 'missing-target',
      weaponIds: ['lrm-15-1'],
    });

    const newEvents = result.events.slice(session.events.length);
    expect(newEvents.map((event) => event.type)).toEqual([
      GameEventType.AttackInvalid,
    ]);
    expect(newEvents[0].payload as IAttackInvalidPayload).toMatchObject({
      attackerId: 'a1',
      targetId: 'missing-target',
      weaponId: 'lrm-15-1',
      reason: 'InvalidTarget',
    });
    expect(result.currentState.units.a1.lockState).toBe(
      session.currentState.units.a1.lockState,
    );
  });

  it('POSITIVE: spotter with LOS triggers IndirectFireSpotterSelected', () => {
    const session = setupSessionAtWeaponAttack(true);
    const grid = makeBlockedGrid();

    const result = applyInteractiveSessionAttack({
      session,
      weaponsByUnit: buildWeaponsMap(),
      attackerId: 'a1',
      targetId: 't1',
      weaponIds: ['lrm-15-1'],
      grid,
    });

    // AttackDeclared has the indirect-fire modifier
    const declared = result.events.find(
      (e) => e.type === GameEventType.AttackDeclared,
    );
    expect(declared).toBeDefined();
    const declaredPayload = declared!.payload as IAttackDeclaredPayload;
    const indirectMod = declaredPayload.modifiers.find(
      (m) => m.name === 'Indirect fire',
    );
    expect(indirectMod).toBeDefined();
    expect(indirectMod!.value).toBeGreaterThanOrEqual(1);

    // IndirectFireSpotterSelected event fires
    const spotterEvent = result.events.find(
      (e) => e.type === GameEventType.IndirectFireSpotterSelected,
    );
    expect(spotterEvent).toBeDefined();
    const spotterPayload = spotterEvent!
      .payload as IIndirectFireSpotterSelectedPayload;
    expect(spotterPayload.attackerId).toBe('a1');
    expect(spotterPayload.spotterId).toBe('s1');
    expect(spotterPayload.weaponId).toBe('lrm-15-1');
    expect(spotterPayload.basis).toBe('los');
  });

  it('POSITIVE: walking Forward Observer spotter emits the cancellation event', () => {
    let session = setupSessionAtWeaponAttack(true);
    session = withUnitState(session, 's1', {
      ...session.currentState.units.s1,
      movementThisTurn: MovementType.Walk,
      abilities: ['forward_observer'],
    });
    const grid = makeBlockedGrid();

    const result = applyInteractiveSessionAttack({
      session,
      weaponsByUnit: buildWeaponsMap(),
      attackerId: 'a1',
      targetId: 't1',
      weaponIds: ['lrm-15-1'],
      grid,
    });

    const indirectEvents = result.events.filter(
      (e) =>
        e.type === GameEventType.IndirectFireSpotterSelected ||
        e.type === GameEventType.IndirectFireForwardObserver,
    );
    expect(indirectEvents.map((e) => e.type)).toEqual([
      GameEventType.IndirectFireSpotterSelected,
      GameEventType.IndirectFireForwardObserver,
    ]);

    const forwardObserverPayload = indirectEvents[1]
      .payload as IIndirectFireForwardObserverPayload;
    expect(forwardObserverPayload).toMatchObject({
      attackerId: 'a1',
      spotterId: 's1',
      weaponId: 'lrm-15-1',
      basis: 'los',
      toHitPenalty: 1,
      penaltyCancelled: 1,
    });
  });

  it('POSITIVE: Oblique Attacker reduces indirect-fire declaration penalty', () => {
    let session = setupSessionAtWeaponAttack(true);
    session = withUnitState(session, 'a1', {
      ...session.currentState.units.a1,
      abilities: ['oblique-attacker'],
    });
    const grid = makeBlockedGrid();

    const result = applyInteractiveSessionAttack({
      session,
      weaponsByUnit: buildWeaponsMap(),
      attackerId: 'a1',
      targetId: 't1',
      weaponIds: ['lrm-15-1'],
      grid,
    });

    const declared = result.events.find(
      (e) => e.type === GameEventType.AttackDeclared,
    );
    expect(declared).toBeDefined();
    const declaredPayload = declared!.payload as IAttackDeclaredPayload;
    expect(
      declaredPayload.modifiers.find((m) => m.name === 'Indirect fire'),
    ).toBeUndefined();

    const spotterEvent = result.events.find(
      (e) => e.type === GameEventType.IndirectFireSpotterSelected,
    );
    expect(spotterEvent?.payload).toMatchObject({
      attackerId: 'a1',
      spotterId: 's1',
      weaponId: 'lrm-15-1',
      basis: 'los',
      toHitPenalty: 0,
    });
  });

  it('NEGATIVE: no spotter present rejects blocked-LOS indirect fire', () => {
    const session = setupSessionAtWeaponAttack(false);
    const grid = makeBlockedGrid();

    const result = applyInteractiveSessionAttack({
      session,
      weaponsByUnit: buildWeaponsMap(),
      attackerId: 'a1',
      targetId: 't1',
      weaponIds: ['lrm-15-1'],
      grid,
    });

    const newEvents = result.events.slice(session.events.length);
    expect(newEvents.map((event) => event.type)).toEqual([
      GameEventType.AttackInvalid,
    ]);
    expect(newEvents[0].payload as IAttackInvalidPayload).toMatchObject({
      attackerId: 'a1',
      targetId: 't1',
      weaponId: 'lrm-15-1',
      reason: 'NoLineOfSight',
    });
    expect(result.currentState.units.a1.lockState).toBe(
      session.currentState.units.a1.lockState,
    );

    // No indirect-fire events
    const indirectEvents = result.events.filter(
      (e) =>
        e.type === GameEventType.IndirectFireSpotterSelected ||
        e.type === GameEventType.IndirectFireNarcOverride,
    );
    expect(indirectEvents.length).toBe(0);
  });

  it('BACKWARD-COMPAT: no grid passed — behaves identically to pre-K5', () => {
    const session = setupSessionAtWeaponAttack(true);

    const result = applyInteractiveSessionAttack({
      session,
      weaponsByUnit: buildWeaponsMap(),
      attackerId: 'a1',
      targetId: 't1',
      weaponIds: ['lrm-15-1'],
      // grid intentionally omitted
    });

    const indirectEvents = result.events.filter(
      (e) =>
        e.type === GameEventType.IndirectFireSpotterSelected ||
        e.type === GameEventType.IndirectFireNarcOverride,
    );
    expect(indirectEvents.length).toBe(0);

    const declared = result.events.find(
      (e) => e.type === GameEventType.AttackDeclared,
    );
    const declaredPayload = declared!.payload as IAttackDeclaredPayload;
    const indirectMod = declaredPayload.modifiers.find(
      (m) => m.name === 'Indirect fire',
    );
    expect(indirectMod).toBeUndefined();
  });
});
