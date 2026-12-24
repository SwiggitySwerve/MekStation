import * as H from './addInteractiveCombatCoreUI.smoke.test-helpers';

const {
  Facing,
  GameEventType,
  GamePhase,
  GameSide,
  GameplayLayout,
  React,
  act,
  createDemoHeatSinks,
  createDemoMaxArmor,
  createDemoMaxStructure,
  createDemoPilotNames,
  createDemoSession,
  createDemoUnitSpas,
  createDemoWeapons,
  createInteractiveSessionStub,
  createMinimalGrid,
  createSmallLaser,
  createWeaponPhaseSession,
  fireEvent,
  render,
  renderLayout,
  screen,
  usePhysicalAttackPlanStore,
} = H;

type IDamageAppliedPayload = H.IDamageAppliedPayload;
type IGameEvent = H.IGameEvent;
type IGameSession = H.IGameSession;
type IHexGrid = H.IHexGrid;
type IWeaponStatus = H.IWeaponStatus;
type InteractiveSession = H.InteractiveSession;
type PhysicalAttackIntent = H.PhysicalAttackIntent;
describe('12.3 Damage event adds an entry to the event log', () => {
  it('renders a new event-row when a DamageApplied event is appended', () => {
    const session = createDemoSession();
    const initial = renderLayout({ session });

    fireEvent.click(screen.getByTestId('event-log-toggle'));

    // The turn has no action yet, so it stands as a row of its own.
    expect(screen.getAllByTestId('event-row')[0]).toHaveAttribute(
      'data-event-id',
      'evt-2',
    );

    const damagePayload: IDamageAppliedPayload = {
      unitId: 'unit-opponent-1',
      location: 'center_torso',
      damage: 20,
      armorRemaining: 2,
      structureRemaining: 16,
      locationDestroyed: false,
    };

    const damageEvent: IGameEvent = {
      id: 'evt-damage-1',
      gameId: session.id,
      sequence: session.events.length + 1,
      timestamp: new Date().toISOString(),
      type: GameEventType.DamageApplied,
      turn: session.currentState.turn,
      phase: session.currentState.phase,
      payload: damagePayload,
    };

    const updatedSession: IGameSession = {
      ...session,
      events: [...session.events, damageEvent],
    };

    initial.rerender(
      <GameplayLayout
        session={updatedSession}
        selectedUnitId={null}
        onUnitSelect={jest.fn()}
        onAction={jest.fn()}
        isPlayerTurn={true}
        unitWeapons={createDemoWeapons()}
        maxArmor={createDemoMaxArmor()}
        maxStructure={createDemoMaxStructure()}
        pilotNames={createDemoPilotNames()}
        heatSinks={createDemoHeatSinks()}
        unitSpas={createDemoUnitSpas()}
        playerSide={GameSide.Player}
      />,
    );

    const rows = screen.getAllByTestId('event-row');
    // The newest is on top, and it takes over the empty turn's row.
    expect(rows[0]).toHaveAttribute('data-event-id', 'evt-damage-1');
    expect(rows).toHaveLength(3);
    // Event-count badge on the header updates too.
    expect(screen.getByTestId('event-log-count')).toHaveTextContent(
      `(${updatedSession.events.length})`,
    );
  });
});
