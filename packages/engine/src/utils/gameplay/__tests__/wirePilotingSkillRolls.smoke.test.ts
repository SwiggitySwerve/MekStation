/**
 * Per-change smoke test for wire-piloting-skill-rolls.
 *
 * Asserts the full PSR queue → resolution → fall flow:
 * - PSRTriggered event pushes onto unit.pendingPSRs
 * - resolvePendingPSRs rolls 2d6 vs TN, emits PSRResolved
 * - Failure → UnitFell + PilotHit chain
 * - attemptStandUp: prone unit success → UnitStood; failure → still prone
 */

import { describe, it, expect } from '@jest/globals';

import {
  GameEventType,
  type IGameEvent,
  type IGameSession,
  type IPSRResolvedPayload,
  type IPSRTriggeredPayload,
  type IUnitFellPayload,
  type IUnitStoodPayload,
} from '@/types/gameplay';
import { Facing } from '@/types/gameplay';
import {
  attemptStandUp,
  checkAndQueueDamagePSRs,
  resolvePendingPSRs,
} from '@/utils/gameplay/gameSession';
import { deriveState } from '@/utils/gameplay/gameState';
import { createSwampBogDownPSR } from '@/utils/gameplay/pilotingSkillRolls';

import { mockDiceRoller } from './diceRoller.test-helpers';
import {
  seedDamage,
  stationaryWeaponPhase,
  wireConfig,
  wireRoster,
} from './wireSession.test-helpers';

const config = wireConfig();
const units = wireRoster();

function setupActiveSession(): IGameSession {
  return stationaryWeaponPhase(config, units, [
    [{ q: 0, r: 0 }, Facing.North],
    [{ q: 0, r: -3 }, Facing.South],
  ]);
}

/** A 20+ damage fall: the PSR fails on 2 and the pilot roll reads 3 per die. */
function fallenAttacker(): IGameSession {
  let session = setupActiveSession();
  session = seedDamage(session, 'attacker', 20, 'seed-dmg-attacker');
  session = checkAndQueueDamagePSRs(session);
  session = resolvePendingPSRs(
    session,
    mockDiceRoller([
      { dice: [1, 1], total: 2 },
      { dice: [3, 0], total: 3 },
    ]),
  );
  expect(session.currentState.units['attacker'].prone).toBe(true);
  return session;
}

describe('wire-piloting-skill-rolls — smoke test', () => {
  it('20+ phase damage queues a PSR that resolvePendingPSRs consumes', () => {
    let session = setupActiveSession();
    // Seed 20+ damage on attacker → triggers TwentyPlusPhaseDamage PSR
    session = seedDamage(session, 'attacker', 20, 'seed-dmg-attacker');
    session = checkAndQueueDamagePSRs(session);

    // After checkAndQueue, attacker should have a PSRTriggered event
    // and pendingPSRs should be non-empty.
    const triggered = session.events.filter(
      (e: IGameEvent) =>
        e.type === GameEventType.PSRTriggered &&
        (e.payload as IPSRTriggeredPayload).triggerSource === '20+_damage',
    );
    expect(triggered.length).toBe(1);
    expect(session.currentState.units['attacker'].pendingPSRs?.length).toBe(1);

    // Per `denormalize-event-envelope-and-close-emission-contract-gaps`
    // (piloting-skill-rolls delta — PSRTriggered Carries Base Skill):
    // the trigger payload SHALL carry the unit's base piloting skill
    // (here `units[0].piloting === 5`).
    const triggerPayload = triggered[0].payload as IPSRTriggeredPayload;
    expect(triggerPayload.basePilotingSkill).toBe(5);

    // Roll 9 — passes TN 5 (piloting). resolveAllPSRs internally calls
    // d6Roller twice (taking dice[0] each time), so the mock must
    // return two rolls whose dice[0] values sum to the desired total.
    // 4 + 5 = 9.
    session = resolvePendingPSRs(
      session,
      mockDiceRoller([
        { dice: [4, 0], total: 4 },
        { dice: [5, 0], total: 5 },
      ]),
    );

    const resolved = session.events.find(
      (e: IGameEvent) => e.type === GameEventType.PSRResolved,
    );
    expect(resolved).toBeDefined();
    const payload = resolved!.payload as IPSRResolvedPayload;
    expect(payload.passed).toBe(true);
    expect(payload.roll).toBe(9);

    const fellEvents = session.events.filter(
      (e: IGameEvent) => e.type === GameEventType.UnitFell,
    );
    expect(fellEvents).toHaveLength(0);
  });

  it('PSR failure triggers UnitFell + PilotHit chain', () => {
    let session = setupActiveSession();
    session = seedDamage(session, 'attacker', 20, 'seed-dmg-attacker');
    session = checkAndQueueDamagePSRs(session);

    // Roll 2 (snake eyes) — fails TN 5. Expect PSRResolved failure +
    // UnitFell + PilotHit. Each d6 of the fall uses dice[0] of the next dice.
    session = resolvePendingPSRs(
      session,
      mockDiceRoller([
        { dice: [1, 1], total: 2 }, // PSR roll → fail
        { dice: [2, 0], total: 2 }, // each d6 of the fall: the pilot rolls 4
      ]),
    );

    const resolved = session.events.find(
      (e: IGameEvent) => e.type === GameEventType.PSRResolved,
    );
    const psrPayload = resolved!.payload as IPSRResolvedPayload;
    expect(psrPayload.passed).toBe(false);

    const fellEvents = session.events.filter(
      (e: IGameEvent) => e.type === GameEventType.UnitFell,
    );
    expect(fellEvents).toHaveLength(1);

    // The fall repeats the failed check's reason. Its hits carry their own
    // locations, so the fall names none.
    const fellPayload = fellEvents[0].payload as IUnitFellPayload;
    expect(fellPayload.location).toBeUndefined();
    expect(typeof fellPayload.reason).toBe('string');
    expect(fellPayload.reason!.length).toBeGreaterThan(0);

    const pilotHits = session.events.filter(
      (e: IGameEvent) => e.type === GameEventType.PilotHit,
    );
    expect(pilotHits.length).toBeGreaterThan(0);

    // Reducer should have set prone=true.
    expect(session.currentState.units['attacker'].prone).toBe(true);
  });

  it('swamp bog-down PSR failure marks stuck without UnitFell or PilotHit', () => {
    let session = setupActiveSession();
    const psr = createSwampBogDownPSR('attacker');
    const event: IGameEvent = {
      id: 'seed-swamp-bog-down',
      gameId: session.id,
      sequence: session.events.length,
      timestamp: new Date().toISOString(),
      type: GameEventType.PSRTriggered,
      turn: session.currentState.turn,
      phase: session.currentState.phase,
      actorId: 'attacker',
      payload: {
        unitId: 'attacker',
        reason: psr.reason,
        additionalModifier: psr.additionalModifier,
        triggerSource: psr.triggerSource,
        reasonCode: psr.reasonCode,
      } satisfies IPSRTriggeredPayload,
    };
    const events = [...session.events, event];
    session = {
      ...session,
      events,
      currentState: deriveState(session.id, events),
    };

    session = resolvePendingPSRs(
      session,
      mockDiceRoller([{ dice: [1, 1], total: 2 }]),
    );

    expect(session.currentState.units['attacker']).toMatchObject({
      isStuck: true,
      prone: false,
      pilotWounds: 0,
      pendingPSRs: [],
    });
    expect(
      session.events.some((entry) => entry.type === GameEventType.UnitStuck),
    ).toBe(true);
    expect(
      session.events.some((entry) => entry.type === GameEventType.UnitFell),
    ).toBe(false);
    expect(
      session.events.some((entry) => entry.type === GameEventType.PilotHit),
    ).toBe(false);
  });

  it('attemptStandUp succeeds → emits UnitStood and clears prone', () => {
    let session = fallenAttacker();

    // Now attempt to stand up with a passing roll (10 vs piloting TN 5).
    session = attemptStandUp(
      session,
      'attacker',
      mockDiceRoller([{ dice: [5, 5], total: 10 }]),
    );

    const stood = session.events.find(
      (e: IGameEvent) => e.type === GameEventType.UnitStood,
    );
    expect(stood).toBeDefined();
    const payload = stood!.payload as IUnitStoodPayload;
    expect(payload.unitId).toBe('attacker');
    expect(payload.roll).toBe(10);

    expect(session.currentState.units['attacker'].prone).toBe(false);
  });

  it('attemptStandUp failure leaves the unit prone (no UnitStood)', () => {
    let session = fallenAttacker();

    // Roll 2 — fails the stand-up TN 5. Expect PSRResolved failure but
    // NO UnitStood event, and unit remains prone.
    session = attemptStandUp(
      session,
      'attacker',
      mockDiceRoller([{ dice: [1, 1], total: 2 }]),
    );

    const stoodEvents = session.events.filter(
      (e: IGameEvent) => e.type === GameEventType.UnitStood,
    );
    expect(stoodEvents).toHaveLength(0);
    expect(session.currentState.units['attacker'].prone).toBe(true);
  });

  it('UnitStood enum value is wired (0.5.2 alignment)', () => {
    expect(GameEventType.UnitStood).toBe('unit_stood');
  });
});
