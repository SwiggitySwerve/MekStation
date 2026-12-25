/**
 * Scenario tests for the BA leg-attack action handler
 * (`applyInteractiveSessionLegAttack`) on a real `IGameSession`.
 */

import {
  GameEventType,
  GamePhase,
  GameSide,
  type IGameSession,
  type IGameUnit,
  type ILegAttackResolvedPayload,
} from '@/types/gameplay';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { type ILegAttackResolution } from '@/utils/gameplay/battlearmor/legAttackResolver';
import {
  advancePhase,
  createGameSession,
  rollInitiative,
  startGame,
} from '@/utils/gameplay/gameSession';

import { applyInteractiveSessionLegAttack } from '../InteractiveSession.actions';

// =============================================================================
// Fixtures
// =============================================================================

function buildUnits(): readonly IGameUnit[] {
  return [
    {
      id: 'ba-leg',
      name: 'BA Leg Attacker',
      side: GameSide.Player,
      unitRef: 'ba-ref',
      pilotRef: 'pilot-ba',
      gunnery: 4,
      piloting: 5,
      unitType: UnitType.BATTLE_ARMOR,
      battleArmorInit: {
        squadSize: 4,
        armorPointsPerTrooper: 5,
        hasMagneticClamp: false,
        hasVibroClaws: false,
        vibroClawCount: 0,
      },
    } as unknown as IGameUnit,
    {
      id: 'atlas-target',
      name: 'Atlas',
      side: GameSide.Opponent,
      unitRef: 'atlas-ref',
      pilotRef: 'pilot-atlas',
      gunnery: 4,
      piloting: 5,
    } as IGameUnit,
  ];
}

/**
 * Advance the session to the PhysicalAttack phase so leg attacks are
 * stamped with the appropriate phase value on their emitted events.
 */
function advanceToPhysicalAttack(session: IGameSession): IGameSession {
  let s = startGame(session, GameSide.Player);
  s = rollInitiative(s);
  s = advancePhase(s); // Initiative -> Movement
  s = advancePhase(s); // Movement -> WeaponAttack
  s = advancePhase(s); // WeaponAttack -> PhysicalAttack
  return s;
}

function freshSession(): IGameSession {
  return createGameSession(
    {
      mapRadius: 10,
      turnLimit: 0,
      victoryConditions: ['elimination'],
      optionalRules: [],
    } as never,
    buildUnits(),
  );
}

/** A hit on the left leg for the squad's base 4 points. */
const LEFT_LEG_HIT: ILegAttackResolution = {
  hit: true,
  damage: 4,
  hitLocation: 'Left Leg',
  critModifier: 0,
  rolledLegSide: 'left',
};

// =============================================================================
// Tests — Mek target path
// =============================================================================

describe('PR-L3 leg attack event', () => {
  it('emits LegAttackResolved with the given outcome', () => {
    const session = advanceToPhysicalAttack(freshSession());

    const next = applyInteractiveSessionLegAttack({
      session,
      squadId: 'ba-leg',
      targetUnitId: 'atlas-target',
      resolution: LEFT_LEG_HIT,
      survivingTroopers: 4,
    });

    const events = next.events.filter(
      (e) => e.type === GameEventType.LegAttackResolved,
    );
    expect(events).toHaveLength(1);
    const payload = events[0].payload as ILegAttackResolvedPayload;
    expect(payload.unitId).toBe('ba-leg');
    expect(payload.targetUnitId).toBe('atlas-target');
    expect(payload.hit).toBe(true);
    expect(payload.damage).toBe(4);
    expect(payload.hitLocation).toBe('Left Leg');
    expect(payload.critModifier).toBe(0);
    expect(payload.survivingTroopers).toBe(4);
    expect(events[0].phase).toBe(GamePhase.PhysicalAttack);
  });
});

// =============================================================================
// Tests — Negative cases & idempotency
// =============================================================================

describe('PR-L3 leg attack — negative cases', () => {
  it('emits NO event when the squad id is unknown', () => {
    const session = advanceToPhysicalAttack(freshSession());

    const beforeCount = session.events.length;
    const next = applyInteractiveSessionLegAttack({
      session,
      squadId: 'no-such-squad',
      targetUnitId: 'atlas-target',
      resolution: LEFT_LEG_HIT,
      survivingTroopers: 4,
    });
    expect(next.events.length).toBe(beforeCount);
    expect(
      next.events.filter((e) => e.type === GameEventType.LegAttackResolved),
    ).toHaveLength(0);
  });

  it('emits NO event when the target id is unknown', () => {
    const session = advanceToPhysicalAttack(freshSession());

    const next = applyInteractiveSessionLegAttack({
      session,
      squadId: 'ba-leg',
      targetUnitId: 'no-such-target',
      resolution: LEFT_LEG_HIT,
      survivingTroopers: 4,
    });
    expect(
      next.events.filter((e) => e.type === GameEventType.LegAttackResolved),
    ).toHaveLength(0);
  });

  it('stamps the current turn + phase on the emitted event', () => {
    const session = advanceToPhysicalAttack(freshSession());

    const expectedTurn = session.currentState.turn;
    const next = applyInteractiveSessionLegAttack({
      session,
      squadId: 'ba-leg',
      targetUnitId: 'atlas-target',
      resolution: LEFT_LEG_HIT,
      survivingTroopers: 4,
    });

    const event = next.events.find(
      (e) => e.type === GameEventType.LegAttackResolved,
    )!;
    expect(event.turn).toBe(expectedTurn);
    expect(event.phase).toBe(GamePhase.PhysicalAttack);
  });
});
