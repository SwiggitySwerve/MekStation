import { GameEventType, GamePhase, type IGameEvent } from '@/types/gameplay';

import { resolveHeatPhase } from '../gameSession';
import { setupGameAtHeatPhase, setUnitHeat } from './heatSystem.test-helpers';

describe('resolveHeatPhase', () => {
  describe('skips destroyed units', () => {
    it('does not process destroyed units', () => {
      let session = setupGameAtHeatPhase();
      session = setUnitHeat(session, 'unit-2', 50);

      const destroyEvent: IGameEvent = {
        id: 'destroy-unit-2',
        gameId: session.id,
        sequence: session.events.length,
        timestamp: new Date().toISOString(),
        type: GameEventType.UnitDestroyed,
        turn: session.currentState.turn,
        phase: GamePhase.Heat,
        actorId: 'unit-2',
        payload: { unitId: 'unit-2', cause: 'damage' },
      };
      const events = [...session.events, destroyEvent];
      const { deriveState } = require('../gameState');
      session = {
        ...session,
        events,
        currentState: deriveState(session.id, events),
      };

      const eventCountBefore = session.events.length;
      session = resolveHeatPhase(session);

      const unit2Events = session.events
        .slice(eventCountBefore)
        .filter((e) => e.actorId === 'unit-2');
      expect(unit2Events).toHaveLength(0);
    });
  });
});
