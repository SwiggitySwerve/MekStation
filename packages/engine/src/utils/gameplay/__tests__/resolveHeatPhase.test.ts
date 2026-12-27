/**
 * resolveHeatPhase — event-driven heat integration tests.
 *
 * Heat here comes from the turn's `MovementDeclared` and `AttackDeclared`
 * events, not from setting a unit's heat as `heatSystem.test.ts` does. The
 * shots are locked but never resolved, which still counts their firing heat
 * (`gameSessionHeat.RULES.md`, legacy compatibility).
 */

import {
  createPpc as ppc,
  fixedRoller,
} from '@/simulation/runner/__tests__/heatEnvironmentParity.behavior.test-helpers';
import {
  GamePhase,
  GameSide,
  Facing,
  MovementType,
  GameEventType,
  type IGameConfig,
  type IGameUnit,
  type IGameSession,
  type IHexCoordinate,
  type IHeatPayload,
  RangeBracket,
  type IWeaponAttack,
} from '@/types/gameplay';
import { TerrainType } from '@/types/gameplay/TerrainTypes';

import type { DiceRoller } from '../diceTypes';

import {
  createGameSession,
  startGame,
  rollInitiative,
  advancePhase,
  declareMovement,
  lockMovement,
  declareAttack,
  lockAttack,
  resolveHeatPhase,
} from '../gameSession';
import { getTerrainHeatEffect } from '../heat';
import { createTestConfig, createTestUnit } from './game.test-helpers';

function createTestUnits(): readonly IGameUnit[] {
  return [
    createTestUnit({ id: 'player-1', name: 'Atlas', side: GameSide.Player }),
    createTestUnit({
      id: 'opponent-1',
      name: 'Marauder',
      side: GameSide.Opponent,
    }),
  ];
}

/** ppc-1 to ppc-5: 50 firing heat, well into the shutdown band. */
function fivePpcs(): IWeaponAttack[] {
  return [1, 2, 3, 4, 5].map((n) => ppc(`ppc-${n}`));
}

/**
 * Build a session advanced to the Heat phase.
 *
 * player-1 walks (0 movement heat) and declares `playerWeapons` against
 * opponent-1; opponent-1 runs (2 movement heat) and fires nothing. The
 * caller picks `playerWeapons` to land the post-dissipation heat in the
 * band under test.
 */
function createHeatPhaseSession(
  playerWeapons: IWeaponAttack[] = [ppc('ppc-1')],
  configOverrides: Partial<IGameConfig> = {},
): IGameSession {
  const config = createTestConfig(configOverrides);
  const units = createTestUnits();
  let session = createGameSession(config, units);
  session = startGame(session, GameSide.Player);
  session = rollInitiative(session);
  session = advancePhase(session); // Movement

  const from: IHexCoordinate = { q: 0, r: 0 };
  const to: IHexCoordinate = { q: 1, r: 0 };
  // player-1 walks: 0 movement heat. opponent-1 runs: 2 movement heat.
  session = declareMovement(
    session,
    'player-1',
    from,
    to,
    Facing.North,
    MovementType.Walk,
    1,
    0,
  );
  session = lockMovement(session, 'player-1');
  session = declareMovement(
    session,
    'opponent-1',
    from,
    to,
    Facing.North,
    MovementType.Run,
    2,
    2,
  );
  session = lockMovement(session, 'opponent-1');

  session = advancePhase(session); // Weapon Attack

  session = declareAttack(
    session,
    'player-1',
    'opponent-1',
    playerWeapons,
    10,
    RangeBracket.Medium,
  );
  session = lockAttack(session, 'player-1');
  session = lockAttack(session, 'opponent-1');

  session = advancePhase(session); // Physical Attack phase
  session = advancePhase(session); // Heat phase
  return session;
}

/** Sum the `amount` of every HeatGenerated event for a unit + source. */
function heatGeneratedAmount(
  session: IGameSession,
  unitId: string,
  source: IHeatPayload['source'],
): number {
  return eventsOfType(session, GameEventType.HeatGenerated, unitId)
    .map((e) => e.payload as IHeatPayload)
    .filter((p) => p.source === source)
    .reduce((sum, p) => sum + p.amount, 0);
}

function eventsOfType(
  session: IGameSession,
  type: GameEventType,
  unitId?: string,
) {
  return session.events.filter(
    (e) => e.type === type && (unitId === undefined || e.actorId === unitId),
  );
}

describe('resolveHeatPhase — event-driven heat integration', () => {
  describe('heat accumulation from declared events', () => {
    it('sums firing heat across multiple weapons fired by one unit', () => {
      const session = resolveHeatPhase(
        createHeatPhaseSession([ppc('ppc-1'), ppc('ppc-2'), ppc('ppc-3')]),
        fixedRoller,
      );
      // 3 PPCs × 10 heat.
      expect(heatGeneratedAmount(session, 'player-1', 'firing')).toBe(30);
    });

    it('accumulates environmental heat from terrain effects during heat resolution', () => {
      const session = resolveHeatPhase(
        createHeatPhaseSession([]),
        fixedRoller,
        {
          getEnvironmentHeatEffect: (unitId) =>
            unitId === 'player-1'
              ? getTerrainHeatEffect([{ type: TerrainType.Fire, level: 1 }])
              : 0,
        },
      );

      expect(heatGeneratedAmount(session, 'player-1', 'environment')).toBe(5);
      expect(heatGeneratedAmount(session, 'opponent-1', 'environment')).toBe(0);
    });

    it('emits no firing-heat event for a unit that declared no attack', () => {
      const session = resolveHeatPhase(createHeatPhaseSession(), fixedRoller);
      expect(heatGeneratedAmount(session, 'opponent-1', 'firing')).toBe(0);
    });
  });

  describe('heat dissipation', () => {
    it('dissipates sub-capacity heat fully to zero', () => {
      // 10 firing heat / 2 movement heat are both within a 10-heat-sink
      // dissipation capacity, so net heat clamps to 0.
      const session = resolveHeatPhase(createHeatPhaseSession(), fixedRoller);
      expect(session.currentState.units['player-1'].heat).toBe(0);
      expect(session.currentState.units['opponent-1'].heat).toBe(0);
    });
  });

  describe('shutdown threshold check', () => {
    it('emits a shutdown check once net heat reaches the shutdown band', () => {
      // 5 PPCs = 50 firing heat − 10 dissipation = 40 net heat, well into
      // the shutdown band.
      const session = resolveHeatPhase(
        createHeatPhaseSession(fivePpcs()),
        fixedRoller,
      );
      expect(
        eventsOfType(session, GameEventType.ShutdownCheck, 'player-1').length,
      ).toBeGreaterThanOrEqual(1);
      expect(
        session.currentState.units['player-1'].heat,
      ).toBeGreaterThanOrEqual(14);
    });
  });

  describe('MaxTech heat critical determinism', () => {
    it('derives the default critical-location roll from the injected dice stream', () => {
      const lowRoller: DiceRoller = () => ({
        dice: [1, 1],
        total: 2,
        isSnakeEyes: true,
        isBoxcars: false,
      });
      const heatPhaseSession = createHeatPhaseSession(fivePpcs(), {
        optionalRules: ['maxtech-heat-scale'],
      });
      const randomSpy = jest.spyOn(Math, 'random').mockImplementation(() => {
        throw new Error('ambient randomness consumed');
      });

      try {
        const session = resolveHeatPhase(heatPhaseSession, lowRoller);

        expect(
          eventsOfType(session, GameEventType.CriticalHit, 'player-1').length,
        ).toBeGreaterThanOrEqual(1);
        expect(randomSpy).not.toHaveBeenCalled();
      } finally {
        randomSpy.mockRestore();
      }
    });
  });

  describe('phase contract', () => {
    it('keeps the session in the Heat phase', () => {
      const session = resolveHeatPhase(createHeatPhaseSession(), fixedRoller);
      expect(session.currentState.phase).toBe(GamePhase.Heat);
    });

    it('throws when invoked outside the heat phase', () => {
      const config = createTestConfig();
      let session = createGameSession(config, createTestUnits());
      session = startGame(session, GameSide.Player);
      session = rollInitiative(session);
      session = advancePhase(session); // Movement — not Heat
      expect(() => resolveHeatPhase(session, fixedRoller)).toThrow(
        'Not in heat phase',
      );
    });
  });
});
