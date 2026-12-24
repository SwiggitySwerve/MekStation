/** A local player's driver shakes a swarming squad off through the store. */
import { catalogBattle } from '@/engine/__tests__/catalogBattle';
import { createBattleDraft } from '@/stores/useGameplayStore';
import { GameEventType, GamePhase, MovementType } from '@/types/gameplay';

it('declares the move with the order, staying in the hex', () => {
  const battle = catalogBattle(
    'battlearmor/Elemental Battle Armor [Laser](Sqd5)',
    0,
    'vehicles/Manticore Heavy Tank',
  );
  const { session } = battle;
  session.advancePhase();
  session.completePhysicalAttack('target');
  session.applyPhysicalAttack('attacker', 'target', 'swarm');
  battle.load([6, 3, 6, 3]);
  for (let step = 0; step < 10; step += 1) {
    session.advancePhase();
    if (session.getSession().currentState.phase === GamePhase.Movement) break;
  }
  const store = createBattleDraft();
  store.setState((state) => ({
    interactiveSession: session,
    session: session.getSession(),
    ui: { ...state.ui, selectedUnitId: 'target' },
  }));

  store
    .getState()
    .commitComposedMovement(store.getState().movementIntent, MovementType.Run, {
      shakeOffSwarm: true,
    });

  expect(
    session
      .getSession()
      .events.findLast(({ type }) => type === GameEventType.MovementDeclared)
      ?.payload,
  ).toMatchObject({
    unitId: 'target',
    shakeOffSwarm: true,
    movementType: MovementType.Run,
    mpUsed: 2,
  });
});
