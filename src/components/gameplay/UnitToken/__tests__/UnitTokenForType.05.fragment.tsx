import { BattleViewer } from '../../battleSidesContext';
import * as H from './UnitTokenForType.test-helpers';

const {
  Facing,
  GameSide,
  MovementType,
  React,
  UnitTokenForType,
  act,
  flushRafFrame,
  installRafMock,
  makeToken,
  renderInSvg,
  screen,
  useAnimationQueue,
} = H;

describe('UnitTokenForType movement animation integration', () => {
  beforeEach(() => {
    act(() => {
      useAnimationQueue.getState().reset();
    });
  });

  afterEach(() => {
    act(() => {
      useAnimationQueue.getState().reset();
    });
  });

  it('renders an active movement at the tween start and completes it on unmount', () => {
    const token = makeToken({
      unitId: 'animated-mech',
      position: { q: 2, r: 0 },
    });
    useAnimationQueue.getState().enqueue({
      id: 'move-animated-mech',
      mapId: 'map-1',
      unitId: token.unitId,
      kind: 'movement',
      path: [
        { q: 0, r: 0 },
        { q: 2, r: 0 },
      ],
      mode: MovementType.Walk,
      initialFacing: Facing.North,
      finalFacing: Facing.South,
    });
    const movementAnimation = useAnimationQueue.getState().active[0];

    const { unmount } = renderInSvg(
      <UnitTokenForType
        token={token}
        onClick={jest.fn()}
        movementAnimation={movementAnimation}
      />,
    );

    const wrapper = screen.getByTestId('unit-token-animated-mech');
    expect(wrapper).toHaveAttribute('data-animating', 'true');
    expect(wrapper.getAttribute('transform')).toContain('translate(0, 0)');
    expect(useAnimationQueue.getState().isActive).toBe(true);

    unmount();

    expect(useAnimationQueue.getState().isActive).toBe(false);
  });

  it.each([
    [GameSide.Player, 'var(--tactical-allied)'],
    [GameSide.Opponent, 'var(--tactical-opposing)'],
    [GameSide.Third, '#a855f7'],
  ] as const)('colours Alpha’s jump for %s', (viewer, ink) => {
    const restoreRaf = installRafMock();
    const token = makeToken({
      unitId: 'jumping-mech',
      position: { q: 2, r: 0 },
    });
    useAnimationQueue.getState().enqueue({
      id: 'jumping-mech-animation',
      mapId: 'map-1',
      unitId: token.unitId,
      kind: 'movement',
      path: [
        { q: 0, r: 0 },
        { q: 2, r: 0 },
      ],
      mode: MovementType.Jump,
    });
    const movementAnimation = useAnimationQueue.getState().active[0];

    renderInSvg(
      <BattleViewer.Provider value={viewer}>
        <UnitTokenForType
          token={token}
          onClick={jest.fn()}
          movementAnimation={movementAnimation}
        />
      </BattleViewer.Provider>,
    );

    flushRafFrame(0);
    flushRafFrame(50);

    const arc = screen.getByTestId('jump-arc-jumping-mech');
    expect(arc).toHaveAttribute('stroke', ink);
    expect(Number(arc.getAttribute('opacity'))).toBeGreaterThan(0);

    restoreRaf();
  });
});
