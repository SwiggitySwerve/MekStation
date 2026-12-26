import { WeaponCategory } from '@/types/equipment/weapons/interfaces';
import {
  Facing,
  GameEventType,
  GamePhase,
  GameSide,
  MovementType,
  PSRTrigger,
  RangeBracket,
  type IGameSession,
  type IGameUnit,
  type IPSRTriggeredPayload,
} from '@/types/gameplay';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';
import { UnitType } from '@/types/unit/BattleMechInterfaces';

import {
  createDamageAppliedEvent,
  createPSRTriggeredEvent,
} from '../gameEvents';
import { resolveAllAttacks } from '../gameSessionAttackResolution';
import {
  advancePhase,
  appendEvent,
  createGameSession,
  declareAttack,
  declareMovement,
  startGame,
} from '../gameSessionCore';
import { checkAndQueueDamagePSRs } from '../gameSessionPSR';
import { resolvePendingPSRs } from '../gameSessionPSRResolution';
import { createDiceRoll } from '../hitLocation';

function weaponPhase(target: Partial<IGameUnit> = {}): IGameSession {
  let session = createGameSession(
    {
      mapRadius: 10,
      turnLimit: 10,
      victoryConditions: ['destruction'],
      optionalRules: [],
    },
    ['attacker', 'target', 'control'].map((id) => ({
      id,
      name: id,
      side: id === 'attacker' ? GameSide.Player : GameSide.Opponent,
      unitRef: id,
      pilotRef: id,
      gunnery: 4,
      piloting: 5,
      ...(id === 'target' && target),
    })),
  );
  session = advancePhase(startGame(session, GameSide.Player));
  session = declareMovement(
    session,
    'attacker',
    session.currentState.units.attacker.position,
    { q: 0, r: 0 },
    Facing.North,
    MovementType.Stationary,
    0,
    0,
  );
  session = declareMovement(
    session,
    'target',
    { q: 0, r: 0 },
    { q: 0, r: -2 },
    Facing.South,
    MovementType.Stationary,
    0,
    0,
  );
  return advancePhase(session);
}

function damage(
  session: IGameSession,
  unitId: string,
  amount: number,
): IGameSession {
  return appendEvent(
    session,
    createDamageAppliedEvent({
      gameId: session.id,
      sequence: session.events.length,
      turn: session.currentState.turn,
      phase: session.currentState.phase,
      unitId,
      location: 'center_torso',
      damage: amount,
      armorRemaining: 100,
      structureRemaining: 30,
      locationDestroyed: false,
    }),
  );
}

/** A 5-point laser that hits the target. */
function laserHit(session: IGameSession): IGameSession {
  return resolveAllAttacks(
    declareAttack(
      session,
      'attacker',
      'target',
      [
        {
          weaponId: 'laser',
          weaponName: 'Medium Laser',
          damage: 5,
          heat: 3,
          category: WeaponCategory.ENERGY,
          minRange: 0,
          shortRange: 3,
          mediumRange: 6,
          longRange: 9,
          isCluster: false,
        },
      ],
      2,
      RangeBracket.Short,
    ),
    () => createDiceRoll(3, 4),
  );
}

function thresholds(session: IGameSession) {
  return session.events.filter(
    (event) =>
      event.type === GameEventType.PSRTriggered &&
      (event.payload as IPSRTriggeredPayload).reasonCode ===
        PSRTrigger.PhaseDamage20Plus,
  );
}

describe('phase damage PSR ownership', () => {
  it('queues and rolls exactly once after real attacks cross the threshold', () => {
    let session = damage(weaponPhase(), 'target', 15);
    session = laserHit(session);
    expect(session.currentState.units.target.damageThisPhase).toBe(20);
    session = checkAndQueueDamagePSRs(session);
    expect(thresholds(session)).toHaveLength(1);
    expect(session.currentState.units.target.pendingPSRs).toHaveLength(1);
    expect(session.currentState.units.control.pendingPSRs ?? []).toHaveLength(
      0,
    );
    const roller = jest.fn(() => createDiceRoll(6, 6));
    session = resolvePendingPSRs(session, roller);
    expect(roller).toHaveBeenCalledTimes(2); // Two d6 draws for one PSR.
    expect(
      session.events.filter(
        (event) => event.type === GameEventType.PSRResolved,
      ),
    ).toHaveLength(1);
  });

  // MegaMek 48fcb2f64 TWGameManager.java:17885: +1 whatever the damage, and
  // the same +1 whether the hit itself or the end of the phase asks.
  it.each([20, 40, 60])('makes the check one harder at %i damage', (sum) => {
    const hit = laserHit(damage(weaponPhase(), 'target', sum - 5));
    const swept = checkAndQueueDamagePSRs(damage(weaponPhase(), 'target', sum));
    // Crossed by the laser at 20; past that the end of the phase asks.
    for (const asked of [checkAndQueueDamagePSRs(hit), swept]) {
      expect(thresholds(asked)).toHaveLength(1);
      expect(thresholds(asked)[0].payload).toMatchObject({
        additionalModifier: 1,
        triggerSource: PSRTrigger.PhaseDamage20Plus,
      });
      // Piloting 5 needs a 6, so a 5 falls.
      const rolled = resolvePendingPSRs(asked, () => createDiceRoll(2, 3));
      const resolved = rolled.events.find(
        (event) => event.type === GameEventType.PSRResolved,
      );
      expect(resolved?.payload).toMatchObject({
        targetNumber: 6,
        modifiers: 1,
        passed: false,
      });
      expect(rolled.currentState.units.target.prone).toBe(true);
    }
  });

  // TWGameManager.java:17851-17855.
  it('asks a dual cockpit pilot at 30 damage, not at 20', () => {
    const dual = { crewType: 'DUAL' } as const;
    const hitTo = (sum: number) =>
      checkAndQueueDamagePSRs(
        laserHit(damage(weaponPhase(dual), 'target', sum - 5)),
      );
    expect(thresholds(hitTo(20))).toHaveLength(0);
    expect(thresholds(hitTo(30))).toHaveLength(1);
  });

  // TWGameManager.java:17845: only a unit that can fall is asked.
  it.each<[string, number, Partial<IGameUnit>]>([
    [
      'tank',
      0,
      {
        unitType: UnitType.VEHICLE,
        vehicleInit: {
          motionType: GroundMotionType.TRACKED,
          originalCruiseMP: 4,
          armor: {},
          structure: {},
        },
      },
    ],
    [
      'squad',
      0,
      {
        unitType: UnitType.BATTLE_ARMOR,
        battleArmorInit: { squadSize: 4, armorPointsPerTrooper: 10 },
      },
    ],
    ["'Mech", 1, { unitType: UnitType.BATTLEMECH }],
  ])('a %s that takes 20 damage owes %i rolls', (_name, rolls, unit) => {
    const hurt = damage(weaponPhase(unit), 'target', 20);
    expect(hurt.currentState.units.target.damageThisPhase).toBe(20);
    expect(thresholds(checkAndQueueDamagePSRs(hurt))).toHaveLength(rolls);
  });

  it('keeps qualifying weapon and physical phases separate for the same unit', () => {
    let session = checkAndQueueDamagePSRs(damage(weaponPhase(), 'target', 20));
    session = advancePhase(session);
    expect(session.currentState.phase).toBe(GamePhase.PhysicalAttack);
    session = checkAndQueueDamagePSRs(damage(session, 'target', 20));
    session = checkAndQueueDamagePSRs(session);
    expect(thresholds(session).map((event) => event.phase)).toEqual([
      GamePhase.WeaponAttack,
      GamePhase.PhysicalAttack,
    ]);
    expect(session.currentState.units.target.pendingPSRs).toHaveLength(2);
  });

  it('does not requeue a pending threshold PSR when the same phase is checked twice', () => {
    let session = checkAndQueueDamagePSRs(damage(weaponPhase(), 'target', 20));
    session = checkAndQueueDamagePSRs(session);
    expect(thresholds(session)).toHaveLength(1);
    expect(session.currentState.units.target.pendingPSRs).toHaveLength(1);
  });

  it('preserves under-threshold, other-unit, and unrelated-PSR controls', () => {
    let session = damage(weaponPhase(), 'target', 19);
    session = appendEvent(
      session,
      createPSRTriggeredEvent({
        gameId: session.id,
        sequence: session.events.length,
        turn: session.currentState.turn,
        phase: GamePhase.WeaponAttack,
        unitId: 'target',
        reason: 'Leg damage',
        additionalModifier: 0,
        triggerSource: 'leg_damage',
        basePilotingSkill: 5,
        reasonCode: PSRTrigger.LegDamage,
      }),
    );
    session = checkAndQueueDamagePSRs(session);
    expect(thresholds(session)).toHaveLength(0);
    expect(session.currentState.units.target.pendingPSRs).toHaveLength(1);
    session = checkAndQueueDamagePSRs(damage(session, 'target', 1));
    expect(thresholds(session)).toHaveLength(1);
    expect(
      session.currentState.units.target.pendingPSRs?.map(
        (psr) => psr.reasonCode,
      ),
    ).toEqual([PSRTrigger.LegDamage, PSRTrigger.PhaseDamage20Plus]);
    expect(session.currentState.units.control.pendingPSRs ?? []).toHaveLength(
      0,
    );
  });
});
