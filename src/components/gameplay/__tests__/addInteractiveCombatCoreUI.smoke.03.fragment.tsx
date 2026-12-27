import * as H from './addInteractiveCombatCoreUI.smoke.test-helpers';

const {
  GamePhase,
  act,
  createDemoSession,
  renderLayout,
  screen,
  usePhysicalAttackPlanStore,
} = H;

type IGameSession = H.IGameSession;
describe('Physical attack map intent overlay', () => {
  afterEach(() => {
    act(() => {
      usePhysicalAttackPlanStore.getState().clearPhysicalAttackPlan();
    });
  });

  it('renders physical attack intent arrows in the map SVG layer', () => {
    renderLayout({
      selectedUnitId: 'unit-player-1',
      physicalAttackIntent: {
        variant: 'charge',
        from: { q: 0, r: 0 },
        to: { q: 1, r: 0 },
      },
    });

    const projectionLayer = screen.getByTestId('map-projection-layer');
    const arrow = screen.getByTestId('physical-attack-intent-arrow');
    expect(projectionLayer).toContainElement(arrow);
  });

  /** The physical phase with the player at the origin, selected. */
  function renderPhysical(enemyQ: number): void {
    const session = createDemoSession();
    const physicalSession: IGameSession = {
      ...session,
      currentState: {
        ...session.currentState,
        phase: GamePhase.PhysicalAttack,
        units: {
          ...session.currentState.units,
          'unit-player-1': {
            ...session.currentState.units['unit-player-1'],
            position: { q: 0, r: 0 },
          },
          'unit-opponent-1': {
            ...session.currentState.units['unit-opponent-1'],
            position: { q: enemyQ, r: 0 },
          },
        },
      },
    };

    renderLayout({
      session: physicalSession,
      selectedUnitId: 'unit-player-1',
    });
  }

  it('highlights adjacent physical attack targets on the map', () => {
    renderPhysical(1);

    expect(screen.getByTestId('unit-valid-target-ring')).toBeInTheDocument();
  });

  it('does not highlight physical attack targets outside adjacent range', () => {
    renderPhysical(2);

    expect(screen.queryByTestId('unit-valid-target-ring')).toBeNull();
  });

  it('renders the selected physical target as active on the map', () => {
    usePhysicalAttackPlanStore
      .getState()
      .setPhysicalAttackTarget('unit-opponent-1');
    renderPhysical(1);

    expect(screen.getByTestId('unit-active-target-pulse')).toBeInTheDocument();
  });
});
