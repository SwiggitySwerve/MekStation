/**
 * A flying shutdown ordered on a battle the store holds without an engine, as a
 * reloaded page can: the order is carried out, with its forced landing.
 */
import { catalogBattle } from '@/engine/__tests__/catalogBattle';
import { useGameplayStore } from '@/stores/useGameplayStore';
import { GameEventType, GamePhase } from '@/types/gameplay';
import { availableUnitOrders } from '@/utils/gameplay/unitOrders';

afterEach(() => useGameplayStore.getState().reset());

it('lands a flying VTOL that is ordered to shut down', () => {
  const { session } = catalogBattle(
    'vehicles/Cobra VTOL Transport (Fusion)',
    7,
  );
  session.applyRuntimeMovementState('attacker', {
    source: 'altitude_control_action',
    vehicleAltitude: 3,
  });
  for (let steps = 0; steps < 10; steps++) {
    session.advancePhase();
    if (session.getSession().currentState.phase === GamePhase.Movement) break;
  }
  const active = session.getActiveUnitId();
  if (active && active !== 'attacker') session.passActivation(active);
  const loaded = session.getSession();
  expect(availableUnitOrders(loaded, 'attacker')).toContain('shut-down');

  useGameplayStore.getState().setSession(loaded);
  useGameplayStore
    .getState()
    .handleAction('unit-order', { order: 'shut-down' });

  const after = useGameplayStore.getState().session!;
  expect(after.currentState.units.attacker.shutdown).toBe(true);
  expect(
    after.events.filter((e) => e.type === GameEventType.VTOLCrashCheck),
  ).toHaveLength(1);
});
