import { GameSide, FiringArc, GameEventType } from '@/types/gameplay';

import { createGameSession, startGame } from '../gameSession';
import { determineHitLocation, roll2d6 } from '../hitLocation';
import {
  createConfig,
  makeCreateUnits,
  advanceToWeaponAttack,
  alwaysHitRoller,
} from './weaponDataWiring.test-helpers';

const createUnits = makeCreateUnits();

describe('Weapon Data Wiring', () => {
  describe('Task 1.9: injectable DiceRoller in hitLocation', () => {
    it('roll2d6 with custom roller produces deterministic results', () => {
      let callCount = 0;
      const fixedRoller = () => {
        callCount++;
        return callCount % 2 === 1 ? 3 : 4;
      };

      const result = roll2d6(fixedRoller);
      expect(result.total).toBe(7); // 3 + 4
      expect(result.dice).toEqual([3, 4]);
    });

    it('determineHitLocation with custom roller is deterministic', () => {
      // Fixed roller always returns 4 → 2d6 = 8 → front table = left_torso
      const fixedRoller = () => 4;
      const result = determineHitLocation(FiringArc.Front, fixedRoller);
      expect(result.location).toBe('left_torso');
      expect(result.roll.total).toBe(8);
    });
  });

  describe('malformed events without weaponAttacks (wire-real-weapon-data)', () => {
    it('resolveAttack skips the weapon (no AttackResolved) when weaponAttacks is absent', () => {
      // Per wire-real-weapon-data: the silent `?? 5` damage fallback was a
      // rule-accuracy bug — every weapon with missing data used to fire as a
      // Medium Laser regardless of its actual stats. New behavior: log a
      // warning and skip the weapon so the issue is observable upstream.
      const { logger } = require('@/utils/logger');
      const warnSpy = jest.spyOn(logger, 'warn').mockImplementation();
      const units = createUnits();
      let session = createGameSession(createConfig(), units);
      session = startGame(session, GameSide.Player);
      session = advanceToWeaponAttack(session);

      const { createAttackDeclaredEvent } = require('../gameEvents');
      const sequence = session.events.length;
      const event = createAttackDeclaredEvent(
        session.id,
        sequence,
        session.currentState.turn,
        'player-1',
        'opponent-1',
        ['old-weapon-1'],
        7,
        [],
        // no weaponAttacks parameter
      );

      const { resolveAttack } = require('../gameSession');
      const resolved = resolveAttack(session, event, alwaysHitRoller);

      const resolvedEvents = resolved.events.filter(
        (e: { type: string }) => e.type === GameEventType.AttackResolved,
      );
      expect(resolvedEvents.length).toBe(0);
      expect(warnSpy).toHaveBeenCalledWith(
        expect.stringContaining('weaponAttacks payload missing entry'),
      );
      warnSpy.mockRestore();
    });
  });
});
