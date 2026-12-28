import { GameEventType, type IHeatPayload } from '@/types/gameplay';

import { resolveHeatPhase } from '../gameSession';
import {
  createDiceRoller,
  setupGameAtHeatPhase,
  setUnitHeat,
} from './heatSystem.test-helpers';
import { waterUnder } from './waterBoard.test-helpers';

describe('Water Cooling (Task 5.3)', () => {
  // unit-2 has 10 single heat sinks, so base dissipation is 10.
  it.each([
    {
      name: 'depth-2 water adds +6 dissipation',
      depth: 2,
      startHeat: 17,
      remaining: 1,
      waterBonus: 6,
    },
    {
      name: 'depth-1 water adds +2 dissipation',
      depth: 1,
      startHeat: 15,
      remaining: 3,
      waterBonus: 2,
    },
    {
      name: 'no board → zero water bonus',
      depth: undefined,
      startHeat: 15,
      remaining: 5,
      waterBonus: 0,
    },
  ])('$name', ({ depth, startHeat, remaining, waterBonus }) => {
    let session = setupGameAtHeatPhase();
    session = setUnitHeat(session, 'unit-2', startHeat);

    session = resolveHeatPhase(
      session,
      createDiceRoller(12),
      depth === undefined
        ? undefined
        : { board: waterUnder(session, 'unit-2', depth) },
    );

    expect(session.currentState.units['unit-2'].heat).toBe(remaining);
    const dissipationEvents = session.events.filter(
      (e) => e.type === GameEventType.HeatDissipated && e.actorId === 'unit-2',
    );
    expect(dissipationEvents).toHaveLength(1);
    const payload = dissipationEvents[0].payload as IHeatPayload;
    // Negative delta representation
    expect(payload.amount).toBe(-(10 + waterBonus));
    expect(payload.breakdown?.baseDissipation).toBe(10);
    expect(payload.breakdown?.waterBonus).toBe(waterBonus);
  });
});
