import { GameSide, type IGameUnit } from '@/types/gameplay';

import { resolveHeatPhase } from '../gameSession';
import {
  createDiceRoller,
  setupGameAtHeatPhase,
  setUnitHeat,
  setComponentDamage,
} from './heatSystem.test-helpers';

describe('Heat System Edge Cases', () => {
  it('handles 0 heat with 0 heat sinks', () => {
    const units: IGameUnit[] = [
      {
        id: 'unit-1',
        name: 'Atlas',
        side: GameSide.Player,
        unitRef: 'atlas',
        pilotRef: 'p1',
        gunnery: 4,
        piloting: 5,
        heatSinks: 0,
      },
      {
        id: 'unit-2',
        name: 'Hunchback',
        side: GameSide.Opponent,
        unitRef: 'hbk',
        pilotRef: 'p2',
        gunnery: 4,
        piloting: 5,
        heatSinks: 0,
      },
    ];
    let session = setupGameAtHeatPhase(units);
    session = setUnitHeat(session, 'unit-2', 10);
    session = resolveHeatPhase(session, createDiceRoller(12));

    expect(session.currentState.units['unit-2'].heat).toBe(10);
  });

  it('handles extreme heat values (100+)', () => {
    let session = setupGameAtHeatPhase();
    session = setUnitHeat(session, 'unit-2', 100);

    session = resolveHeatPhase(session, createDiceRoller(12));

    // After 10 HS dissipation: 90. Auto-shutdown at 30+.
    expect(session.currentState.units['unit-2'].heat).toBe(90);
    expect(session.currentState.units['unit-2'].shutdown).toBe(true);
  });

  it('consolidated dissipation = heat sinks - destroyed heat sinks', () => {
    let session = setupGameAtHeatPhase();
    session = setUnitHeat(session, 'unit-1', 30);
    session = setComponentDamage(session, 'unit-1', { heatSinksDestroyed: 5 });

    session = resolveHeatPhase(session, createDiceRoller(12));

    // 20 HS - 5 destroyed = 15 dissipation. 30 - 15 = 15.
    expect(session.currentState.units['unit-1'].heat).toBe(15);
  });
});
