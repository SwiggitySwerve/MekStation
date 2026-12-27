/**
 * Per-change smoke test for wire-heat-generation-and-effects.
 *
 * Asserts the per-source HeatGenerated events and heat dissipation for a
 * running and a standing attacker that each fire a PPC. Startup rolls are
 * covered in gameSessionHeat.startupContract.test.ts.
 */

import { describe, it, expect } from '@jest/globals';

import {
  GameEventType,
  GameSide,
  type IGameEvent,
  type IGameSession,
  type IHeatPayload,
  MovementType,
  RangeBracket,
  WeaponCategory,
} from '@/types/gameplay';
import { Facing } from '@/types/gameplay';
import {
  advancePhase,
  createGameSession,
  declareAttack,
  declareMovement,
  lockMovement,
  resolveAllAttacks,
  startGame,
} from '@/utils/gameplay/gameSession';
import { resolveHeatPhase } from '@/utils/gameplay/gameSessionHeat';

import { mockDiceRoller } from './diceRoller.test-helpers';
import { wireConfig, wireRoster } from './wireSession.test-helpers';

const config = wireConfig();
const units = wireRoster();

const ppc = [
  {
    weaponId: 'ppc-1',
    weaponName: 'PPC',
    damage: 10,
    heat: 10,
    category: WeaponCategory.ENERGY,
    minRange: 3,
    shortRange: 6,
    mediumRange: 12,
    longRange: 18,
  },
];

/**
 * Run the full turn sequence to weapon phase: create → start → movement
 * (both units, with attacker running to generate +2 movement heat) →
 * weapon attack phase advance.
 */
function setupToWeaponPhase(opts: { running?: boolean } = {}) {
  let session = createGameSession(config, units);
  session = startGame(session, GameSide.Player);
  session = advancePhase(session); // movement

  const movementType = opts.running
    ? MovementType.Run
    : MovementType.Stationary;
  const heatGenerated = opts.running ? 2 : 0;
  session = declareMovement(
    session,
    'attacker',
    { q: 0, r: 0 },
    { q: 0, r: 0 },
    Facing.North,
    movementType,
    0,
    heatGenerated,
  );
  session = lockMovement(session, 'attacker');
  session = declareMovement(
    session,
    'target',
    { q: 0, r: -6 },
    { q: 0, r: -6 },
    Facing.South,
    MovementType.Stationary,
    0,
    0,
  );
  session = lockMovement(session, 'target');

  session = advancePhase(session); // weapon attack
  return session;
}

function heatGenEvents(session: IGameSession, unitId: string): IGameEvent[] {
  return session.events.filter(
    (e) =>
      e.type === GameEventType.HeatGenerated &&
      (e.payload as IHeatPayload).unitId === unitId,
  );
}

/**
 * Fires one PPC from a fresh weapon phase and resolves the turn's heat. The
 * PPC's heat rides on the declaration, so the fixed dice only keep resolution
 * predictable.
 */
function firePpcAndResolveHeat(running: boolean): IGameSession {
  let session = setupToWeaponPhase({ running });
  session = declareAttack(
    session,
    'attacker',
    'target',
    ppc,
    4,
    RangeBracket.Medium,
  );
  session = resolveAllAttacks(
    session,
    mockDiceRoller([
      { dice: [5, 5], total: 10 },
      { dice: [4, 3], total: 7 },
    ]),
  );

  // Advance: physical → heat
  session = advancePhase(session); // physical
  session = advancePhase(session); // heat
  return resolveHeatPhase(
    session,
    mockDiceRoller([{ dice: [4, 4], total: 8 }]),
  );
}

describe('wire-heat-generation-and-effects — smoke test', () => {
  it('emits per-source HeatGenerated events (movement + firing) for a running + firing attacker', () => {
    // Attacker runs (+2 heat) and fires 1 PPC (+10 heat). Expect two
    // HeatGenerated events (source=movement, source=firing) plus a
    // HeatDissipated covering the 10 HS budget. Final heat = 0+2+10-10=2.
    const session = firePpcAndResolveHeat(true);

    const attackerHeatEvents = heatGenEvents(session, 'attacker');
    const sources = attackerHeatEvents.map(
      (e) => (e.payload as IHeatPayload).source,
    );
    expect(sources).toContain('movement');
    expect(sources).toContain('firing');

    const moveEvent = attackerHeatEvents.find(
      (e) => (e.payload as IHeatPayload).source === 'movement',
    );
    expect((moveEvent!.payload as IHeatPayload).amount).toBe(2);
    const firingEvent = attackerHeatEvents.find(
      (e) => (e.payload as IHeatPayload).source === 'firing',
    );
    expect((firingEvent!.payload as IHeatPayload).amount).toBe(10);

    // Final heat for attacker after dissipation: 0 + 2 + 10 - 10 = 2
    expect(session.currentState.units['attacker'].heat).toBe(2);
  });

  it('does NOT emit a movement HeatGenerated when unit stood still', () => {
    const session = firePpcAndResolveHeat(false);

    const attackerHeatEvents = heatGenEvents(session, 'attacker');
    const sources = attackerHeatEvents.map(
      (e) => (e.payload as IHeatPayload).source,
    );
    expect(sources).not.toContain('movement');
    expect(sources).toContain('firing');
  });
});
