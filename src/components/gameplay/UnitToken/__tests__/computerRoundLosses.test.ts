import { catalogBattle } from '@/engine/__tests__/catalogBattle';
import { useGameplayStore } from '@/stores/useGameplayStore';
import {
  GameEventType,
  type IDamageAppliedPayload,
  type IUnitGameState,
} from '@/types/gameplay';
import {
  isRearCombatLocation,
  torsoStructureMirror,
} from '@/types/gameplay/CombatLocationHelpers';
import { applyEvent } from '@/utils/gameplay/gameState/gameStateReducer';
import { getArmForSideTorso } from '@/utils/gameplay/torsoLoss';

import { projectEvents } from '../UnitTokenForType.projectors';

function points(unit: IUnitGameState) {
  return (
    Object.values(unit.armor).reduce((a, b) => a + b, 0) +
    Object.entries(unit.structure).reduce(
      (total, [part, value]) =>
        total + (isRearCombatLocation(part) ? 0 : value),
      0,
    )
  );
}

afterEach(() => useGameplayStore.getState().reset());

it('accounts for every unit in every computer round, including the last volley', () => {
  const { session } = catalogBattle(
    'battlemechs/2-star-league/standard/Atlas AS7-D',
    10,
  );
  useGameplayStore.setState({ interactiveSession: session, session: null });
  let rounds = 0;
  let excluded = 0;
  do {
    const before = session.getState();
    const start = session.getSession().events.length;
    useGameplayStore.getState().stepSpectatorTurn();
    const { events, currentState } = session.getSession();
    // Measure collateral at the instant the torso fell. An earlier hit to
    // that arm in this same round still counts.
    const collateral = new Map<string, number>();
    let state = before;
    for (const event of events.slice(start)) {
      const previous = state;
      state = applyEvent(state, event);
      if (event.type !== GameEventType.DamageApplied) continue;
      const { unitId, location, locationDestroyed } =
        event.payload as IDamageAppliedPayload;
      const twin = torsoStructureMirror(location);
      if (!locationDestroyed || !twin) continue;
      const arm = getArmForSideTorso(location);
      const lost = (unit: IUnitGameState) =>
        (unit.armor[twin] ?? 0) +
        (arm ? unit.armor[arm] + unit.structure[arm] : 0);
      collateral.set(
        unitId,
        (collateral.get(unitId) ?? 0) +
          lost(previous.units[unitId]) -
          lost(state.units[unitId]),
      );
    }
    for (const [id, unit] of Object.entries(before.units)) {
      const delta = points(unit) - points(currentState.units[id]);
      const shown = projectEvents(
        id,
        events,
        { visibleToViewer: true },
        before.turn,
      ).damageEntries.reduce((n, d) => n + d.amount, 0);
      const lost = collateral.get(id) ?? 0;
      excluded += lost;
      expect({ id, turn: before.turn, shown }).toEqual({
        id,
        turn: before.turn,
        shown: delta - lost,
      });
    }
    expect(++rounds).toBeLessThan(60);
  } while (!session.isGameOver());
  expect(excluded).toBeGreaterThan(0);
});
