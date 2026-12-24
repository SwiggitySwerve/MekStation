import { GameEventType, GamePhase, type IGameEvent } from '@/types/gameplay';

import { formatEvent } from '../EventLogDisplay.formatters';

it('says that a unit walked backwards', () => {
  const event = {
    type: GameEventType.MovementDeclared,
    phase: GamePhase.Movement,
    payload: {
      unitId: 'a',
      movementType: 'walk',
      mpUsed: 3,
      backward: true,
    },
  } as unknown as IGameEvent;
  expect(JSON.stringify(formatEvent(event))).toContain(
    'Walked backwards (3 MP)',
  );
});

it('says that only part of a mixed move was walked backwards', () => {
  const event = {
    type: GameEventType.MovementDeclared,
    phase: GamePhase.Movement,
    payload: {
      unitId: 'a',
      movementType: 'walk',
      mpUsed: 3,
      backwardHexes: [1],
    },
  } as unknown as IGameEvent;
  expect(JSON.stringify(formatEvent(event))).toContain(
    'Walked partly backwards (3 MP)',
  );
});
