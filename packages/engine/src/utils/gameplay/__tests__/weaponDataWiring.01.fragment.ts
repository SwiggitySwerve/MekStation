/**
 * Weapon Data Wiring Integration Tests
 *
 * Verifies that real weapon data (damage, heat, ranges) flows from
 * attack declaration through resolution, replacing hardcoded values.
 */

import {
  GameSide,
  GameEventType,
  type IAttackResolvedPayload,
} from '@/types/gameplay';

import {
  createGameSession,
  startGame,
  resolveAllAttacks,
} from '../gameSession';
import {
  createConfig,
  makeCreateUnits,
  advanceToWeaponAttack,
  alwaysHitRoller,
  declareAcAndLaser,
} from './weaponDataWiring.test-helpers';

const createUnits = makeCreateUnits();

// =============================================================================
// Tests: Weapon damage flows from declaration to resolution
// =============================================================================

describe('Weapon Data Wiring', () => {
  describe('Task 1.1 / 1.10: resolveAttack uses real weapon damage', () => {
    it('multiple weapons should each deal their own damage', () => {
      const units = createUnits();
      let session = createGameSession(createConfig(), units);
      session = startGame(session, GameSide.Player);
      session = advanceToWeaponAttack(session);

      session = declareAcAndLaser(session);

      session = resolveAllAttacks(session, alwaysHitRoller);

      const resolvedEvents = session.events.filter(
        (e) => e.type === GameEventType.AttackResolved,
      );
      expect(resolvedEvents.length).toBe(2);

      const damages = resolvedEvents.map(
        (e) => (e.payload as IAttackResolvedPayload).damage,
      );
      expect(damages).toContain(20);
      expect(damages).toContain(5);
    });
  });
});
