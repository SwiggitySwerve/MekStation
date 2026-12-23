/**
 * The combat catalog's ejection anchor: the utility command a player presses,
 * the lifecycle event and the network intent.
 */
import { isKnownLimitation } from '@/simulation/core/knownLimitations';
import { GameEventType, GamePhase, GAME_INTENT_TYPES } from '@/types/gameplay';
import { createUnitEjectedEvent } from '@/utils/gameplay/gameEvents';

import { buildUtilityCommands } from '../utilityCommands';

it('tracks ejection as UI-visible with lifecycle event and network intent support', () => {
  const ejectCommand = buildUtilityCommands().find(
    (command) => command.id === 'utility.eject',
  );
  const event = createUnitEjectedEvent(
    'catalog-ejection',
    1,
    1,
    GamePhase.Movement,
    'player-1',
    'player_declared',
  );

  expect(ejectCommand?.commit({} as never).actionId).toBe('eject');
  expect(event.type).toBe(GameEventType.UnitEjected);
  expect(event.payload).toMatchObject({
    unitId: 'player-1',
    reason: 'player_declared',
  });
  expect(GAME_INTENT_TYPES).toContain('eject');
  expect(
    isKnownLimitation({
      invariant: 'combat-ejection',
      severity: 'warning',
      message: 'ejection network intent not implemented',
      context: {},
    }),
  ).toBe(false);
});
