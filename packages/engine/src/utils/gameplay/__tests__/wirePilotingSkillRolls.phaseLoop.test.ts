/**
 * Phase-loop + replay test for wire-piloting-skill-rolls.
 *
 * Complements the smoke test by exercising the *engine path* — not just
 * the helpers in isolation. Asserts:
 *
 * - The live interactive phase driver (`advanceInteractiveSessionPhase`)
 *   queues damage PSRs when the weapon phase closes and resolves them in
 *   WeaponAttack, before it enters PhysicalAttack.
 * - Replay determinism (task 10.2 / 11.6): reprocessing the event log
 *   through `deriveState` yields a state equivalent (pendingPSRs,
 *   prone flag, pilot wounds) to the live session.
 */

import { describe, it, expect } from '@jest/globals';

import {
  advanceInteractiveSessionPhase,
  type IInteractiveSessionPhaseContext,
} from '@/engine/InteractiveSession.phases';
import { diceRollerForResolvers } from '@/engine/InteractiveSession.resolvers';
import { SeededD6Roller } from '@/simulation/core';
import {
  GameEventType,
  GamePhase,
  type IGameEvent,
  type IGameSession,
} from '@/types/gameplay';
import { Facing } from '@/types/gameplay';
import { deriveState } from '@/utils/gameplay/gameState';

import {
  seedDamage,
  stationaryWeaponPhase,
  wireConfig,
  wireRoster,
} from './wireSession.test-helpers';

const config = wireConfig();
const units = wireRoster();

/**
 * Advance the session up to the WeaponAttack phase with each unit in a
 * Stationary lock. Mirrors the smoke-test setup so the engine path can
 * be walked from weapon → heat → end deterministically.
 */
function setupAtWeaponPhase(): IGameSession {
  return stationaryWeaponPhase(config, units, [
    [{ q: 0, r: 0 }, Facing.North],
    [{ q: 0, r: -3 }, Facing.South],
  ]);
}

/**
 * The PSR drain needs a roller: a session with none throws
 * (`SessionHasNoDiceRollerError`, C-1c PR 0). One seeded stream for the
 * suite; the assertions do not depend on whether a roll passes.
 */
const PSR_DICE = diceRollerForResolvers(new SeededD6Roller(7).asD6Roller());

/**
 * Run one live interactive phase advance. The d6 roller is left to the
 * resolver defaults, the 2d6 roller is the seeded one above, and
 * `isGameOver` is false: this suite is about the PSR queue and drain, not
 * victory.
 */
function advanceLivePhase(session: IGameSession): IGameSession {
  let current = session;
  const context: IInteractiveSessionPhaseContext = {
    getSession: () => current,
    setSession: (next) => {
      current = next;
    },
    d6RollerForResolvers: () => undefined,
    diceRollerForResolvers: () => PSR_DICE,
    physicalContextByUnit: () => new Map(),
    movementByUnit: new Map(),
    environmentHeatEffectAt: () => 0,
    isGameOver: () => false,
  };
  advanceInteractiveSessionPhase(context);
  return current;
}

/** 20 damage on the attacker, so the phase-damage PSR fires. */
function seedAttackerDamage(session: IGameSession): IGameSession {
  const eventId = `seed-attacker-${session.events.length}`;
  return seedDamage(session, 'attacker', 20, eventId);
}

describe('wire-piloting-skill-rolls — engine phase loop', () => {
  it('engine advance from WeaponAttack asks for the PSR and rolls it', () => {
    let session = setupAtWeaponPhase();
    session = seedAttackerDamage(session);

    // advanceLivePhase on WeaponAttack should lock + resolve
    // attacks, then call `checkAndQueueDamagePSRs`, then advance to
    // PhysicalAttack. The check is rolled before the phase changes.
    session = advanceLivePhase(session);

    expect(session.currentState.phase).toBe(GamePhase.PhysicalAttack);
    const triggered = session.events.filter(
      (e: IGameEvent) => e.type === GameEventType.PSRTriggered,
    );
    expect(triggered.length).toBe(1);
    const resolved = session.events.filter(
      (e: IGameEvent) => e.type === GameEventType.PSRResolved,
    );
    expect(resolved).toHaveLength(1);
    expect(resolved[0].phase).toBe(GamePhase.WeaponAttack);
    expect(session.currentState.units['attacker'].pendingPSRs).toEqual([]);
  });

  it('replay determinism: deriveState from events reproduces live state', () => {
    let session = setupAtWeaponPhase();
    session = seedAttackerDamage(session);
    session = advanceLivePhase(session); // asks for the PSR and rolls it
    session = advanceLivePhase(session); // physical → heat
    session = advanceLivePhase(session); // heat → end
    session = advanceLivePhase(session); // end → next turn

    // Reprocessing the event log gives the same pendingPSRs, prone,
    // pilotWounds, pilotConscious and destroyed for the attacker. Only these
    // five fields are compared.
    const replayed = deriveState(session.id, session.events);

    const liveAttacker = session.currentState.units['attacker'];
    const replayedAttacker = replayed.units['attacker'];

    expect(replayedAttacker.pendingPSRs).toEqual(liveAttacker.pendingPSRs);
    expect(replayedAttacker.prone).toBe(liveAttacker.prone);
    expect(replayedAttacker.pilotWounds).toBe(liveAttacker.pilotWounds);
    expect(replayedAttacker.pilotConscious).toBe(liveAttacker.pilotConscious);
    expect(replayedAttacker.destroyed).toBe(liveAttacker.destroyed);
  });
});
