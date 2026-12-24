import {
  HEAT_THRESHOLDS,
  HEAT_TO_HIT_TABLE,
  ENGINE_HIT_HEAT,
  getShutdownTN,
  getStartupTN,
  getAmmoExplosionTN,
  getHeatMovementPenalty,
  getHeatToHitModifier,
  getMaxTechHeatCriticalDamageAvoidTN,
  getPilotHeatDamage,
  getMaxTechPilotHeatDamageAvoidTN,
} from '@/constants/heat';
import { EngineType } from '@/types/construction/EngineType';
import {
  GameEventType,
  GamePhase,
  GameSide,
  GameStatus,
  Facing,
  MovementType,
  LockState,
  type IGameEvent,
  type IGameUnit,
  type IAmmoExplosionPayload,
  type IDamageAppliedPayload,
  type IComponentDamageState,
  IShutdownCheckPayload,
  IStartupAttemptPayload,
  type IPilotHitPayload,
  IPSRTriggeredPayload,
  IHeatPayload,
  PSRTrigger,
} from '@/types/gameplay';
import { buildStructuralCriticalSlotManifest } from '@/utils/gameplay/criticalHitResolution/manifest';

import {
  createGameSession,
  startGame,
  advancePhase,
  resolveHeatPhase,
  type DiceRoller,
} from '../gameSession';

// =============================================================================
// Test Helpers
// =============================================================================

function createDiceRoller(total: number): DiceRoller {
  return () => ({
    dice: [Math.ceil(total / 2), Math.floor(total / 2)] as readonly number[],
    total,
    isSnakeEyes: total === 2,
    isBoxcars: total === 12,
  });
}

function createSequentialDiceRoller(totals: number[]): DiceRoller {
  let idx = 0;
  return () => {
    const total = totals[idx % totals.length];
    idx++;
    return {
      dice: [Math.ceil(total / 2), Math.floor(total / 2)] as readonly number[],
      total,
      isSnakeEyes: total === 2,
      isBoxcars: total === 12,
    };
  };
}

function createTestUnits(): IGameUnit[] {
  return [
    {
      id: 'unit-1',
      name: 'Atlas AS7-D',
      side: GameSide.Player,
      unitRef: 'atlas',
      pilotRef: 'pilot-1',
      gunnery: 4,
      piloting: 5,
      heatSinks: 20,
    },
    {
      id: 'unit-2',
      name: 'Hunchback HBK-4G',
      side: GameSide.Opponent,
      unitRef: 'hunchback',
      pilotRef: 'pilot-2',
      gunnery: 4,
      piloting: 5,
      heatSinks: 10,
    },
  ];
}

function setupGameAtHeatPhase() {
  const config = {
    mapRadius: 10,
    turnLimit: 10,
    victoryConditions: ['destruction'],
    optionalRules: [],
  };

  let session = createGameSession(config, createTestUnits());
  session = startGame(session, GameSide.Player);

  // Advance through Initiative -> Movement -> WeaponAttack -> PhysicalAttack -> Heat
  session = advancePhase(session); // -> Movement
  session = advancePhase(session); // -> WeaponAttack
  session = advancePhase(session); // -> PhysicalAttack
  session = advancePhase(session); // -> Heat

  return session;
}

function setupGameAtHeatPhaseWithUnits(units: IGameUnit[]) {
  const config = {
    mapRadius: 10,
    turnLimit: 10,
    victoryConditions: ['destruction'],
    optionalRules: [],
  };

  let session = createGameSession(config, units);
  session = startGame(session, GameSide.Player);
  session = advancePhase(session); // -> Movement
  session = advancePhase(session); // -> WeaponAttack
  session = advancePhase(session); // -> PhysicalAttack
  session = advancePhase(session); // -> Heat

  return session;
}

/**
 * Injects heat into a unit by appending a HeatGenerated event.
 * This survives deriveState replay (unlike direct state mutation).
 */
function setUnitHeat(
  session: ReturnType<typeof setupGameAtHeatPhase>,
  unitId: string,
  targetHeat: number,
) {
  const currentHeat = session.currentState.units[unitId]?.heat ?? 0;
  const delta = targetHeat - currentHeat;
  if (delta <= 0) return session;

  const event: IGameEvent = {
    id: `heat-inject-${unitId}`,
    gameId: session.id,
    sequence: session.events.length,
    timestamp: new Date().toISOString(),
    type: GameEventType.HeatGenerated,
    turn: session.currentState.turn,
    phase: GamePhase.Heat,
    actorId: unitId,
    payload: {
      unitId,
      amount: delta,
      source: 'external' as const,
      newTotal: targetHeat,
    },
  };

  const events = [...session.events, event];
  const { deriveState } = require('../gameState');
  const currentState = deriveState(session.id, events);

  return { ...session, events, currentState };
}

/**
 * Injects component damage into a unit by appending CriticalHitResolved events.
 * This survives deriveState replay.
 */
function setComponentDamage(
  session: ReturnType<typeof setupGameAtHeatPhase>,
  unitId: string,
  damage: Partial<IComponentDamageState>,
) {
  let currentSession = session;

  const damageEntries: Array<{ componentType: string; count: number }> = [];
  if (damage.engineHits)
    damageEntries.push({ componentType: 'engine', count: damage.engineHits });
  if (damage.heatSinksDestroyed)
    damageEntries.push({
      componentType: 'heat_sink',
      count: damage.heatSinksDestroyed,
    });
  if (damage.lifeSupport)
    damageEntries.push({
      componentType: 'life_support',
      count: damage.lifeSupport,
    });
  if (damage.gyroHits)
    damageEntries.push({ componentType: 'gyro', count: damage.gyroHits });
  if (damage.sensorHits)
    damageEntries.push({ componentType: 'sensor', count: damage.sensorHits });

  for (const entry of damageEntries) {
    for (let i = 0; i < entry.count; i++) {
      const event: IGameEvent = {
        id: `crit-inject-${unitId}-${entry.componentType}-${i}`,
        gameId: currentSession.id,
        sequence: currentSession.events.length,
        timestamp: new Date().toISOString(),
        type: GameEventType.CriticalHitResolved,
        turn: currentSession.currentState.turn,
        phase: GamePhase.Heat,
        actorId: unitId,
        payload: {
          unitId,
          location: 'center_torso',
          slotIndex: i,
          componentType: entry.componentType,
          componentName: entry.componentType,
          effect: `${entry.componentType}_hit`,
          destroyed: false,
        },
      };
      const events = [...currentSession.events, event];
      const { deriveState } = require('../gameState');
      const currentState = deriveState(currentSession.id, events);
      currentSession = { ...currentSession, events, currentState };
    }
  }

  return currentSession;
}

function seedUnitArmorStructure(
  session: ReturnType<typeof setupGameAtHeatPhase>,
  unitId: string,
  armor: Record<string, number>,
  structure: Record<string, number>,
) {
  let currentSession = session;
  const { deriveState } = require('../gameState');
  const locations = new Set([...Object.keys(armor), ...Object.keys(structure)]);

  for (const location of Array.from(locations)) {
    const event: IGameEvent = {
      id: `seed-${unitId}-${location}`,
      gameId: currentSession.id,
      sequence: currentSession.events.length,
      timestamp: new Date().toISOString(),
      type: GameEventType.DamageApplied,
      turn: currentSession.currentState.turn,
      phase: GamePhase.Heat,
      actorId: unitId,
      payload: {
        unitId,
        location,
        damage: 0,
        armorRemaining: armor[location] ?? 0,
        structureRemaining: structure[location] ?? 0,
        locationDestroyed: false,
      },
    };
    const events = [...currentSession.events, event];
    currentSession = {
      ...currentSession,
      events,
      currentState: deriveState(currentSession.id, events),
    };
  }

  return currentSession;
}

function createAmmoCookoffUnits(
  caseProtection?: Readonly<Record<string, 'case' | 'case_ii'>>,
): IGameUnit[] {
  return [
    {
      id: 'unit-1',
      name: 'Spotter',
      side: GameSide.Player,
      unitRef: 'spotter',
      pilotRef: 'pilot-1',
      gunnery: 4,
      piloting: 5,
      heatSinks: 0,
    },
    {
      id: 'unit-2',
      name: 'Ammo Subject',
      side: GameSide.Opponent,
      unitRef: 'ammo-subject',
      pilotRef: 'pilot-2',
      gunnery: 4,
      piloting: 5,
      heatSinks: 0,
      ammoConstruction: [
        {
          binId: 'rt-ac20-bin',
          weaponType: 'AC/20',
          location: 'right_torso',
          maxRounds: 5,
          damagePerRound: 20,
          isExplosive: true,
        },
      ],
      // A standard engine: the lost side torso takes no engine slot with it.
      criticalSlotManifest: buildStructuralCriticalSlotManifest({
        engineType: EngineType.STANDARD,
        engineRating: 250,
      }),
      ...(caseProtection !== undefined ? { caseProtection } : {}),
    },
  ];
}

// =============================================================================
// constants/heat.ts Formula Tests
// =============================================================================

describe('resolveHeatPhase', () => {
  describe('heat-induced ammo explosions with CASE', () => {
    it('routes protected cookoff damage through CASE cap without transfer or unit destruction', () => {
      let session = setupGameAtHeatPhaseWithUnits(
        createAmmoCookoffUnits({ right_torso: 'case' }),
      );
      session = seedUnitArmorStructure(
        session,
        'unit-2',
        {
          right_torso: 10,
          center_torso: 20,
        },
        {
          right_torso: 10,
          center_torso: 20,
        },
      );
      session = setUnitHeat(session, 'unit-2', 30);

      // MegaMek 48fcb2f64 HeatResolver.java:805-806: heat 30 still rolls
      // against 8, so the first roll (the ammo check) is a failing 7; every
      // later roll stays 12.
      let ammoCheckRolled = false;
      session = resolveHeatPhase(session, () => {
        const total = ammoCheckRolled ? 12 : 7;
        ammoCheckRolled = true;
        return createDiceRoller(total)();
      });

      const ammoExplosion = session.events.find(
        (event) =>
          event.type === GameEventType.AmmoExplosion &&
          event.actorId === 'unit-2',
      );
      expect(ammoExplosion?.payload as IAmmoExplosionPayload).toMatchObject({
        unitId: 'unit-2',
        location: 'right_torso',
        binId: 'rt-ac20-bin',
        caseProtection: 'case',
        source: 'HeatInduced',
      });

      const heatDamage = session.events
        .filter(
          (event) =>
            event.type === GameEventType.DamageApplied &&
            event.actorId === 'unit-2' &&
            event.phase === GamePhase.Heat,
        )
        .map((event) => event.payload as IDamageAppliedPayload)
        .filter((payload) => payload.damage > 0);
      expect(heatDamage).toEqual([
        expect.objectContaining({
          unitId: 'unit-2',
          location: 'right_torso',
          damage: 10,
          armorRemaining: 10,
          structureRemaining: 0,
          locationDestroyed: true,
        }),
      ]);

      const pilotHit = session.events.find(
        (event) =>
          event.type === GameEventType.PilotHit &&
          event.actorId === 'unit-2' &&
          event.phase === GamePhase.Heat &&
          (event.payload as IPilotHitPayload).source === 'ammo_explosion',
      );
      // MegaMek 48fcb2f64 TWGameManager.java:24662-24694: CASE contains the
      // damage, not the two pilot hits.
      expect(pilotHit?.payload as IPilotHitPayload).toMatchObject({
        wounds: 2,
        totalWounds: 2,
      });

      expect(
        session.events.some(
          (event) =>
            event.type === GameEventType.TransferDamage &&
            event.actorId === 'unit-2' &&
            event.phase === GamePhase.Heat,
        ),
      ).toBe(false);
      expect(
        session.events.some(
          (event) =>
            event.type === GameEventType.UnitDestroyed &&
            event.actorId === 'unit-2',
        ),
      ).toBe(false);
      expect(
        session.currentState.units['unit-2'].ammoState?.['rt-ac20-bin']
          .remainingRounds,
      ).toBe(0);
      expect(session.currentState.units['unit-2'].destroyed).toBe(false);
    });
  });
});
