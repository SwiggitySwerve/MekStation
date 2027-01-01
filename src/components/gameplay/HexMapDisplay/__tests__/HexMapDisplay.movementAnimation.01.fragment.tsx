import { hexagonOf } from '@/utils/gameplay/boardShape';

import * as H from './HexMapDisplay.movementAnimation.test-helpers';

const {
  HexMapDisplay,
  MovementType,
  act,
  makeToken,
  render,
  screen,
  useAnimationQueue,
  resetAnimationQueueAroundEach,
} = H;

describe('HexMapDisplay movement animation ordering', () => {
  resetAnimationQueueAroundEach();

  it('renders moving tokens after static tokens so they appear on top', () => {
    const moving = makeToken({
      unitId: 'moving',
      position: { q: 1, r: 0 },
    });
    const staticToken = makeToken({
      unitId: 'static',
      position: { q: 0, r: 0 },
    });
    useAnimationQueue.getState().enqueue({
      id: 'move-top',
      mapId: 'map-1',
      unitId: moving.unitId,
      kind: 'movement',
      path: [
        { q: 0, r: 0 },
        { q: 1, r: 0 },
      ],
      mode: MovementType.Walk,
    });

    const { unmount } = render(
      <HexMapDisplay
        mapId="map-1"
        size={hexagonOf(1)}
        tokens={[moving, staticToken]}
        selectedHex={null}
      />,
    );

    const tokenOrder = screen
      .getAllByTestId(/^unit-token-/)
      .map((node) => node.getAttribute('data-testid'));
    expect(tokenOrder).toEqual(['unit-token-static', 'unit-token-moving']);

    act(() => {
      unmount();
    });
  });
});
