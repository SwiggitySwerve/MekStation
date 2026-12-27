import {
  GameEventType,
  GameSide,
  type IGameUnit,
  type IHeatPayload,
} from '@/types/gameplay';

import { resolveHeatPhase } from '../gameSession';
import {
  createDiceRoller,
  setupGameAtHeatPhase,
  setUnitHeat,
  setComponentDamage,
} from './heatSystem.test-helpers';

describe('Heat Sink Rating (Task 4.3)', () => {
  function setupWithHeatSinkType(heatSinks: number, type: 'single' | 'double') {
    const units: IGameUnit[] = [
      {
        id: 'unit-1',
        name: 'Player Mech',
        side: GameSide.Player,
        unitRef: 'p1',
        pilotRef: 'pp1',
        gunnery: 4,
        piloting: 5,
        heatSinks: 1, // placeholder; we test unit-2
      },
      {
        id: 'unit-2',
        name: 'Subject Mech',
        side: GameSide.Opponent,
        unitRef: 's1',
        pilotRef: 'sp1',
        gunnery: 4,
        piloting: 5,
        heatSinks,
        heatSinkType: type,
      },
    ];
    return setupGameAtHeatPhase(units);
  }

  it('10 single heat sinks dissipate 10 (rating 1)', () => {
    let session = setupWithHeatSinkType(10, 'single');
    session = setUnitHeat(session, 'unit-2', 12);

    session = resolveHeatPhase(session, createDiceRoller(12));

    // 10 HS × 1 = 10 dissipation. 12 - 10 = 2.
    expect(session.currentState.units['unit-2'].heat).toBe(2);
    const dissipationEvents = session.events.filter(
      (e) => e.type === GameEventType.HeatDissipated && e.actorId === 'unit-2',
    );
    expect(dissipationEvents).toHaveLength(1);
    const payload = dissipationEvents[0].payload as IHeatPayload;
    // `amount` on HeatDissipated is a negative delta per `createHeatDissipatedEvent`
    expect(payload.amount).toBe(-10);
    expect(payload.breakdown?.baseDissipation).toBe(10);
    expect(payload.breakdown?.waterBonus).toBe(0);
  });

  it('10 double heat sinks dissipate 20 (rating 2)', () => {
    let session = setupWithHeatSinkType(10, 'double');
    session = setUnitHeat(session, 'unit-2', 25);

    session = resolveHeatPhase(session, createDiceRoller(12));

    // 10 HS × 2 = 20 dissipation. 25 - 20 = 5.
    expect(session.currentState.units['unit-2'].heat).toBe(5);
    const dissipationEvents = session.events.filter(
      (e) => e.type === GameEventType.HeatDissipated && e.actorId === 'unit-2',
    );
    expect(dissipationEvents).toHaveLength(1);
    const payload = dissipationEvents[0].payload as IHeatPayload;
    // Negative delta representation
    expect(payload.amount).toBe(-20);
    expect(payload.breakdown?.baseDissipation).toBe(20);
  });

  it.each([
    {
      name: '10 single heat sinks with 3 destroyed dissipate 7',
      type: 'single' as const,
      startHeat: 10,
      remaining: 3,
      cooling: 7,
    },
    {
      name: '10 double heat sinks with 3 destroyed dissipate 14 (rating respected on loss)',
      type: 'double' as const,
      startHeat: 20,
      remaining: 6,
      cooling: 14,
    },
  ])('$name', ({ type, startHeat, remaining, cooling }) => {
    let session = setupWithHeatSinkType(10, type);
    session = setUnitHeat(session, 'unit-2', startHeat);
    session = setComponentDamage(session, 'unit-2', {
      heatSinksDestroyed: 3,
    });

    session = resolveHeatPhase(session, createDiceRoller(12));

    // (10 - 3) × rating dissipation, taken from the starting heat
    expect(session.currentState.units['unit-2'].heat).toBe(remaining);
    const dissipationEvents = session.events.filter(
      (e) => e.type === GameEventType.HeatDissipated && e.actorId === 'unit-2',
    );
    const payload = dissipationEvents[0].payload as IHeatPayload;
    expect(payload.breakdown?.baseDissipation).toBe(cooling);
  });
});
