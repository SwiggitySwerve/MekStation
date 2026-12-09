import {
  Facing,
  HexMapDisplay,
  act,
  fireEvent,
  makeToken,
  render,
  screen,
  useAnimationQueue,
} from './HexMapDisplay.movementAnimation.test-helpers';

function renderSelectedWithOverlays() {
  const selected = makeToken({
    unitId: 'selected',
    isSelected: true,
    position: { q: 0, r: 0 },
    facing: Facing.North,
  });
  const view = render(
    <HexMapDisplay
      mapId="map-1"
      radius={2}
      tokens={[selected]}
      selectedHex={null}
      attackRange={[{ q: 1, r: 0 }]}
    />,
  );
  fireEvent.click(screen.getByTestId('overlay-toggle-los'));
  fireEvent.mouseEnter(screen.getByTestId('hex-1-0'));
  expect(screen.getByTestId('firing-arc-overlay')).toBeInTheDocument();
  expect(screen.getByTestId('los-overlay')).toBeInTheDocument();
  return view;
}

describe('HexMapDisplay overlay gate during movement animations', () => {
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

  it('keeps LOS and firing arcs up while an AI move tweens', () => {
    const { unmount } = renderSelectedWithOverlays();

    act(() => {
      useAnimationQueue.getState().enqueue({
        id: 'movement-ai',
        mapId: 'map-1',
        unitId: 'ai-1',
        kind: 'movement',
        path: [
          { q: -2, r: 2 },
          { q: -1, r: 2 },
        ],
        holdsPhaseAdvance: false,
      });
    });

    expect(screen.getByTestId('firing-arc-overlay')).toBeInTheDocument();
    expect(screen.getByTestId('los-overlay')).toBeInTheDocument();
    act(() => unmount());
  });

  it('still hides them while the player commit animates', () => {
    const { unmount } = renderSelectedWithOverlays();

    act(() => {
      useAnimationQueue.getState().enqueue({
        id: 'movement-own',
        mapId: 'map-1',
        unitId: 'selected',
        kind: 'movement',
        path: [
          { q: 0, r: 0 },
          { q: 0, r: 1 },
        ],
      });
    });

    expect(screen.queryByTestId('firing-arc-overlay')).toBeNull();
    expect(screen.queryByTestId('los-overlay')).toBeNull();
    act(() => unmount());
  });
});
