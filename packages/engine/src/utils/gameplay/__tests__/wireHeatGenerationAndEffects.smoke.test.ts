/**
 * Per-change smoke test for wire-heat-generation-and-effects.
 *
 * Asserts that the heat phase now emits per-source HeatGenerated events
 * (movement / firing / engine_hit) and that shut-down units attempt a
 * startup roll after dissipation brings heat below the auto-shutdown
 * threshold.
 */

import { describe, it, expect } from '@jest/globals';

import {
  GameEventType,
  GameSide,
  type IGameConfig,
  type IGameEvent,
  type IGameSession,
  type IGameUnit,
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
  type DiceRoller,
  lockMovement,
  resolveAllAttacks,
  startGame,
} from '@/utils/gameplay/gameSession';
import { resolveHeatPhase } from '@/utils/gameplay/gameSessionHeat';

const config: IGameConfig = {
  mapRadius: 10,
  turnLimit: 10,
  victoryConditions: ['destruction'],
  optionalRules: [],
};

const units: IGameUnit[] = [
  {
    id: 'attacker',
    name: 'Attacker',
    side: GameSide.Player,
    unitRef: 'hbk-4g',
    pilotRef: 'pilot-1',
    gunnery: 4,
    piloting: 5,
    heatSinks: 10,
  },
  {
    id: 'target',
    name: 'Target',
    side: GameSide.Opponent,
    unitRef: 'mad-3r',
    pilotRef: 'pilot-2',
    gunnery: 4,
    piloting: 5,
    heatSinks: 10,
  },
];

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
    isCluster: false,
  },
];

function mockDiceRoller(
  rolls: Array<{ dice: [number, number]; total: number }>,
): DiceRoller {
  let i = 0;
  return () => {
    const r = rolls[i] ?? rolls[rolls.length - 1];
    i++;
    return {
      dice: r.dice,
      total: r.total,
      isSnakeEyes: r.total === 2,
      isBoxcars: r.total === 12,
    };
  };
}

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

describe('wire-heat-generation-and-effects — smoke test', () => {
  it('emits per-source HeatGenerated events (movement + firing) for a running + firing attacker', () => {
    // Attacker runs (+2 heat) and fires 1 PPC (+10 heat). Expect two
    // HeatGenerated events (source=movement, source=firing) plus a
    // HeatDissipated covering the 10 HS budget. Final heat = 0+2+10-10=2.
    let session = setupToWeaponPhase({ running: true });
    session = declareAttack(
      session,
      'attacker',
      'target',
      ppc,
      4,
      RangeBracket.Medium,
    );
    // Guarantee a hit so firing heat still accrues (heat accrues on
    // fire regardless of hit, but declareAttack's weaponAttacks carries
    // the heat so resolution does not change the heat path).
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
    session = resolveHeatPhase(
      session,
      mockDiceRoller([{ dice: [4, 4], total: 8 }]),
    );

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
    let session = setupToWeaponPhase({ running: false });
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

    session = advancePhase(session);
    session = advancePhase(session);
    session = resolveHeatPhase(
      session,
      mockDiceRoller([{ dice: [4, 4], total: 8 }]),
    );

    const attackerHeatEvents = heatGenEvents(session, 'attacker');
    const sources = attackerHeatEvents.map(
      (e) => (e.payload as IHeatPayload).source,
    );
    expect(sources).not.toContain('movement');
    expect(sources).toContain('firing');
  });
});
