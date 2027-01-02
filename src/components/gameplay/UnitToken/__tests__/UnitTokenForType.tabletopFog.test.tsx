/**
 * Token display boundary on the tabletop board: placement on raised tiles,
 * a moving-heading arrow for visible units, and fog redaction of contacts
 * the viewer cannot see.
 */
import type { ITabletopProjection } from '@/components/gameplay/HexMapDisplay/tabletopProjection';
import type { IHexCoordinate, MovementAnimationMode } from '@/types/gameplay';

import { hexToPixel } from '@/components/gameplay/HexMapDisplay/renderHelpers';
import { TabletopProjectionContext } from '@/components/gameplay/HexMapDisplay/TabletopContext';
import { tabletopHeadingDegrees } from '@/components/gameplay/HexMapDisplay/tabletopProjection';

import * as H from './UnitTokenForType.test-helpers';

const {
  Facing,
  GameEventType,
  GameSide,
  MovementType,
  React,
  TokenUnitType,
  UnitTokenForType,
  VehicleMotionType,
  act,
  flushRafFrame,
  installRafMock,
  makeEvent,
  makeToken,
  render,
  screen,
  useAnimationQueue,
} = H;

const LIFT = { x: 7, y: -11 };

function liftedCenter(hex: IHexCoordinate): { x: number; y: number } {
  const p = hexToPixel(hex);
  return { x: p.x + LIFT.x, y: p.y + LIFT.y };
}

const projection: ITabletopProjection = {
  rotationStep: 1,
  levelHeight: 7.33,
  upright: 'rotate(-60) scale(1 1.3157894736842106)',
  lift: () => 11,
  halfClearances: () => null,
  offset: () => LIFT,
  center: liftedCenter,
  screen: liftedCenter,
  contains: () => true,
  groundLookup: () => new Map(),
  baseClearance: () => 26.33,
};

function renderTabletop(ui: React.ReactElement) {
  return render(
    <svg>
      <TabletopProjectionContext.Provider value={projection}>
        {ui}
      </TabletopProjectionContext.Provider>
    </svg>,
  );
}

function enqueueMove(
  unitId: string,
  path: readonly IHexCoordinate[],
  mode: MovementAnimationMode = MovementType.Walk,
) {
  useAnimationQueue.getState().enqueue({
    id: `move-${unitId}`,
    mapId: 'map-1',
    unitId,
    kind: 'movement',
    path: [...path],
    mode,
    initialFacing: Facing.North,
    finalFacing: Facing.Southeast,
  });
  return useAnimationQueue.getState().active[0];
}

function translateOf(element: Element): string {
  return element.getAttribute('transform') ?? '';
}

describe('UnitTokenForType tabletop placement', () => {
  beforeEach(() => act(() => useAnimationQueue.getState().reset()));
  afterEach(() => act(() => useAnimationQueue.getState().reset()));

  it('places a static token at the lifted tile centre', () => {
    const token = makeToken({ unitId: 'static', position: { q: 1, r: 0 } });
    renderTabletop(<UnitTokenForType token={token} onClick={jest.fn()} />);

    const { x, y } = liftedCenter({ q: 1, r: 0 });
    expect(translateOf(screen.getByTestId('unit-token-static'))).toContain(
      `translate(${x}, ${y})`,
    );
    expect(screen.queryByTestId('tabletop-moving-heading-static')).toBeNull();
  });

  it('starts a movement tween at the lifted centre and draws a heading arrow', () => {
    const token = makeToken({ unitId: 'walker', position: { q: 2, r: 0 } });
    const animation = enqueueMove('walker', [
      { q: 0, r: 0 },
      { q: 2, r: 0 },
    ]);
    renderTabletop(
      <UnitTokenForType
        token={token}
        onClick={jest.fn()}
        movementAnimation={animation}
      />,
    );

    const wrapper = screen.getByTestId('unit-token-walker');
    expect(wrapper).toHaveRole('group');
    expect(wrapper).toHaveAccessibleName(/id walker/);
    expect(wrapper).toHaveAttribute('data-animating', 'true');
    const start = liftedCenter({ q: 0, r: 0 });
    expect(translateOf(wrapper)).toContain(`translate(${start.x}, ${start.y})`);

    const arrow = screen.getByTestId('tabletop-moving-heading-walker');
    expect(arrow).toHaveAttribute('pointer-events', 'none');
    expect(arrow).toHaveAttribute('aria-hidden', 'true');
    expect(arrow.parentElement).toHaveAttribute(
      'transform',
      projection.upright,
    );
    expect(arrow).toHaveAttribute(
      'transform',
      `rotate(${tabletopHeadingDegrees(Facing.North, projection.rotationStep)})`,
    );
  });

  it('draws the jump arc between lifted centres', () => {
    const restoreRaf = installRafMock();
    const token = makeToken({ unitId: 'jumper', position: { q: 2, r: 0 } });
    const animation = enqueueMove(
      'jumper',
      [
        { q: 0, r: 0 },
        { q: 2, r: 0 },
      ],
      MovementType.Jump,
    );
    renderTabletop(
      <UnitTokenForType
        token={token}
        onClick={jest.fn()}
        movementAnimation={animation}
      />,
    );
    flushRafFrame(0);
    flushRafFrame(50);

    const start = liftedCenter({ q: 0, r: 0 });
    const end = liftedCenter({ q: 2, r: 0 });
    const d = screen.getByTestId('jump-arc-jumper').getAttribute('d') ?? '';
    expect(d.startsWith(`M ${start.x} ${start.y} Q`)).toBe(true);
    expect(d.endsWith(`${end.x} ${end.y}`)).toBe(true);
    restoreRaf();
  });

  it('keeps legacy pixel placement outside the tabletop', () => {
    const token = makeToken({ unitId: 'flat', position: { q: 1, r: 0 } });
    render(
      <svg>
        <UnitTokenForType token={token} onClick={jest.fn()} />
      </svg>,
    );
    const { x, y } = hexToPixel({ q: 1, r: 0 });
    expect(translateOf(screen.getByTestId('unit-token-flat'))).toContain(
      `translate(${x}, ${y})`,
    );
  });
});

describe('UnitTokenForType fogged contacts', () => {
  beforeEach(() => act(() => useAnimationQueue.getState().reset()));
  afterEach(() => act(() => useAnimationQueue.getState().reset()));

  const secretContact = () =>
    makeToken({
      unitId: 'contact',
      name: 'Secret Behemoth',
      designation: 'SBH-9',
      side: GameSide.Opponent,
      unitType: TokenUnitType.Vehicle,
      vehicleMotionType: VehicleMotionType.Hover,
      altitude: 3,
      position: { q: 3, r: 0 },
      lastKnownPosition: { q: 1, r: 0 },
      fogStatus: 'lastKnown',
      facing: Facing.South,
      isProne: true,
      isActiveUnit: true,
    });

  it.each([
    ['tabletop', renderTabletop],
    ['flat', (ui: React.ReactElement) => render(<svg>{ui}</svg>)],
  ] as const)(
    'shows only a neutral stale contact at the last known hex (%s)',
    (_mode, renderMode) => {
      const animation = enqueueMove('contact', [
        { q: 1, r: 0 },
        { q: 3, r: 0 },
      ]);
      const { container } = renderMode(
        <UnitTokenForType
          token={secretContact()}
          onClick={jest.fn()}
          movementAnimation={animation}
        />,
      );

      const wrapper = screen.getByTestId('unit-token-contact');
      const text = container.textContent ?? '';
      const label = wrapper.getAttribute('aria-label') ?? '';
      for (const secret of ['Secret Behemoth', 'SBH-9']) {
        expect(text).not.toContain(secret);
        expect(label).not.toContain(secret);
      }
      for (const leak of ['vehicle', 'Hover', 'altitude', 'prone', 'active']) {
        expect(label).not.toContain(leak);
      }
      expect(label).not.toContain('opponent');
      expect(label).toContain('Unknown contact');
      expect(label).toContain('last known position 1,0');
      expect(wrapper).toHaveRole('group');
      expect(wrapper).toHaveAccessibleName(label);
      expect(screen.getByTestId('fog-marker-contact')).toHaveAccessibleName(
        'Last known contact',
      );
      expect(screen.getByTestId('fog-marker-contact')).toHaveRole('img');

      expect(wrapper).not.toHaveAttribute('data-unit-type');
      expect(wrapper).not.toHaveAttribute('data-vehicle-motion-type');
      expect(wrapper).not.toHaveAttribute('data-vehicle-altitude');
      expect(wrapper).not.toHaveAttribute('data-token-facing');
      expect(wrapper).not.toHaveAttribute('data-token-source-position');
      expect(wrapper).not.toHaveAttribute('data-animating');
      expect(wrapper).toHaveAttribute('data-token-map-position', '1,0');
      expect(wrapper).toHaveAttribute('data-fog-status', 'lastKnown');

      // Neither the live route nor its heading is drawn.
      const shown = _mode === 'tabletop' ? liftedCenter : hexToPixel;
      const { x, y } = shown({ q: 1, r: 0 });
      expect(translateOf(wrapper)).toContain(`translate(${x}, ${y})`);
      expect(
        screen.queryByTestId('tabletop-moving-heading-contact'),
      ).toBeNull();
      expect(screen.queryByTestId('jump-arc-contact')).toBeNull();

      // No per-type silhouette or status marker; one neutral symbol.
      expect(screen.getByTestId('unknown-contact-contact')).toBeInTheDocument();
      expect(screen.getByTestId('fog-marker-contact')).toBeInTheDocument();
      expect(screen.queryByTestId('vehicle-altitude-badge')).toBeNull();
      expect(screen.queryByTestId('unit-prone-tag-contact')).toBeNull();
      expect(screen.queryByTestId('unit-active-marker-contact')).toBeNull();
      expect(wrapper.querySelectorAll('rect')).toHaveLength(0);
      // Stale contacts carry no heading on the tabletop; the flat board keeps
      // only the neutral last-observed wedge.
      const wedge = screen.queryByTestId('last-observed-wedge-contact');
      if (_mode === 'tabletop') {
        expect(wedge).toBeNull();
      } else {
        expect(wedge).toHaveAttribute('transform', 'rotate(180)');
      }

      // The withheld movement is released rather than left queued.
      expect(useAnimationQueue.getState().isActive).toBe(false);
    },
  );

  it('crosses out a destroyed known contact on the tabletop from the reduced event only', () => {
    const contact = { ...secretContact(), isDestroyed: true };
    const view = renderTabletop(
      <UnitTokenForType token={contact} onClick={jest.fn()} events={[]} />,
    );
    expect(screen.queryByTestId('unit-destroyed-overlay')).toBeNull();

    view.rerender(
      <svg>
        <TabletopProjectionContext.Provider value={projection}>
          <UnitTokenForType
            token={contact}
            onClick={jest.fn()}
            events={[
              makeEvent(GameEventType.UnitDestroyed, {
                unitId: 'contact',
                cause: 'damage',
              }),
            ]}
          />
        </TabletopProjectionContext.Provider>
      </svg>,
    );
    const wrapper = screen.getByTestId('unit-token-contact');
    expect(
      wrapper.querySelector('[data-testid="unit-destroyed-overlay"]'),
    ).not.toBeNull();
    expect(wrapper.getAttribute('aria-label') ?? '').not.toContain(
      'Secret Behemoth',
    );
    expect(screen.queryByTestId('last-observed-wedge-contact')).toBeNull();
  });
});
