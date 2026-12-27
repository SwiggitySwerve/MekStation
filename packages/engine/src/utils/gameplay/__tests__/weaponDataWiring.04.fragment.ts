import {
  GameSide,
  RangeBracket,
  type IWeaponAttack,
  GameEventType,
  type IHeatPayload,
} from '@/types/gameplay';

import {
  createGameSession,
  startGame,
  advancePhase,
  declareAttack,
  lockAttack,
  resolveAllAttacks,
  resolveHeatPhase,
} from '../gameSession';
import {
  createConfig,
  makeCreateUnits,
  advanceToWeaponAttack,
  declareAcAndLaser,
} from './weaponDataWiring.test-helpers';

const createUnits = makeCreateUnits();

describe('Weapon Data Wiring', () => {
  describe('Task 1.5: weapon heat flows through heat phase', () => {
    it('heat phase uses actual weapon heat values', () => {
      const units = createUnits({ playerHeatSinks: 15 });
      let session = createGameSession(createConfig(), units);
      session = startGame(session, GameSide.Player);
      session = advanceToWeaponAttack(session);

      // AC/20 (7 heat) + ML (3 heat) = 10 heat
      session = declareAcAndLaser(session);
      session = resolveAllAttacks(session);
      session = advancePhase(session); // → PhysicalAttack
      session = advancePhase(session); // → Heat

      session = resolveHeatPhase(session);

      const heatGenEvents = session.events.filter(
        (e) =>
          e.type === GameEventType.HeatGenerated && e.actorId === 'player-1',
      );
      // Per `wire-heat-generation-and-effects` task 13.1: HeatGenerated
      // now emits per-source (movement/firing/engine_hit) — assert the
      // firing event carries the AC/20(7) + ML(3) = 10 sum. Movement
      // event fires separately with amount 1.
      const firingEvent = heatGenEvents.find(
        (e) => (e.payload as IHeatPayload).source === 'firing',
      );
      expect(firingEvent).toBeDefined();
      expect((firingEvent!.payload as IHeatPayload).amount).toBe(10);
      const movementEvent = heatGenEvents.find(
        (e) => (e.payload as IHeatPayload).source === 'movement',
      );
      expect(movementEvent).toBeDefined();
      expect((movementEvent!.payload as IHeatPayload).amount).toBe(1);
    });
  });

  describe('Task 1.6: unit heat sinks used instead of hardcoded 10', () => {
    it.each([
      [
        'unit with 15 heat sinks dissipates 15 heat',
        { playerHeatSinks: 15 },
        6,
      ],
      ['unit without heatSinks field defaults to 10', undefined, 11],
    ])('%s', (_name, options, heat) => {
      const units = createUnits(options);
      let session = createGameSession(createConfig(), units);
      session = startGame(session, GameSide.Player);
      session = advanceToWeaponAttack(session);

      const ppc: IWeaponAttack = {
        weaponId: 'ppc-1',
        weaponName: 'PPC',
        damage: 10,
        heat: 10,
        category: 'energy' as never,
        minRange: 3,
        shortRange: 6,
        mediumRange: 12,
        longRange: 18,
      };
      session = declareAttack(
        session,
        'player-1',
        'opponent-1',
        [ppc, { ...ppc, weaponId: 'ppc-2' }],
        6,
        RangeBracket.Short,
      );
      session = lockAttack(session, 'player-1');
      session = lockAttack(session, 'opponent-1');
      session = resolveAllAttacks(session);
      session = advancePhase(session); // → PhysicalAttack
      session = advancePhase(session); // → Heat

      session = resolveHeatPhase(session);

      // The heat phase adds 1 movement and 20 firing heat, then dissipates
      // 15 with the sinks set or 10 by default.
      expect(session.currentState.units['player-1'].heat).toBe(heat);
    });
  });
});
