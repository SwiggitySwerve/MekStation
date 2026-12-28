import * as H from './UnitTokenForType.test-helpers';

const {
  Facing,
  React,
  TokenUnitType,
  UnitTokenForType,
  VehicleMotionType,
  act,
  makeToken,
  renderInSvg,
  screen,
  useAnimationQueue,
} = H;

describe('UnitTokenForType dispatcher routing', () => {
  const noop = jest.fn();

  beforeEach(() => {
    jest.clearAllMocks();
    act(() => {
      useAnimationQueue.getState().reset();
    });
  });

  afterEach(() => {
    act(() => {
      useAnimationQueue.getState().reset();
    });
  });

  it('renders a <g> with data-testid="unit-token-unit-1" for any token', () => {
    const token = makeToken({ unitType: TokenUnitType.Mech });
    renderInSvg(<UnitTokenForType token={token} onClick={noop} />);
    const wrapper = screen.getByTestId('unit-token-unit-1');
    expect(wrapper).toBeInTheDocument();
    expect(wrapper).toHaveAttribute('data-unit-type', TokenUnitType.Mech);
    expect(wrapper).toHaveAttribute('data-token-map-position', '0,0');
    expect(wrapper).toHaveAttribute('data-token-source-position', '0,0');
    expect(wrapper).toHaveAttribute('data-token-facing', `${Facing.North}`);
    expect(wrapper).toHaveAttribute(
      'aria-label',
      expect.stringContaining('type mech'),
    );
    expect(wrapper).toHaveAttribute(
      'aria-label',
      expect.stringContaining('position 0,0'),
    );
  });

  it('renders a fogged contact as the neutral contact symbol only', () => {
    const token = makeToken({
      unitType: TokenUnitType.Mech,
      fogStatus: 'lastKnown',
      lastKnownPosition: { q: 1, r: 0 },
    });
    renderInSvg(<UnitTokenForType token={token} onClick={noop} />);

    expect(screen.getByTestId('fog-marker-unit-1')).toBeInTheDocument();
    // Only the neutral contact symbol: the per-type body is not drawn.
    expect(screen.getByTestId('unknown-contact-unit-1')).toBeInTheDocument();
    expect(screen.queryByText('TST-1')).not.toBeInTheDocument();
    expect(screen.queryByText('Test Unit')).not.toBeInTheDocument();
  });

  it('renders last-known contacts at their last visible hex', () => {
    const token = makeToken({
      unitType: TokenUnitType.Mech,
      fogStatus: 'lastKnown',
      position: { q: 0, r: 0 },
      lastKnownPosition: { q: 1, r: 0 },
    });
    renderInSvg(<UnitTokenForType token={token} onClick={noop} />);

    expect(
      screen.getByTestId('unit-token-unit-1').getAttribute('transform'),
    ).toContain('translate(60');
    expect(screen.getByTestId('unit-token-unit-1')).toHaveAttribute(
      'data-token-map-position',
      '1,0',
    );
    // Fog: the contact's live hex (0,0) is not the viewer's to know.
    expect(screen.getByTestId('unit-token-unit-1')).not.toHaveAttribute(
      'data-token-source-position',
    );
    expect(screen.getByTestId('fog-marker-unit-1')).toBeInTheDocument();
  });

  it('Vehicle → renders a <rect> body element', () => {
    const token = makeToken({ unitType: TokenUnitType.Vehicle });
    renderInSvg(<UnitTokenForType token={token} onClick={noop} />);
    const wrapper = screen.getByTestId('unit-token-unit-1');
    expect(wrapper.querySelectorAll('rect').length).toBeGreaterThan(0);
  });

  it.each([
    ['VTOL', VehicleMotionType.VTOL, 4],
    ['WiGE', VehicleMotionType.WiGE, 2],
  ])(
    'Vehicle %s exposes altitude metadata and aria context',
    (name, vehicleMotionType, altitude) => {
      const token = makeToken({
        unitType: TokenUnitType.Vehicle,
        vehicleMotionType,
        altitude,
      });
      renderInSvg(<UnitTokenForType token={token} onClick={noop} />);
      const wrapper = screen.getByTestId('unit-token-unit-1');

      expect(wrapper).toHaveAttribute('data-unit-type', TokenUnitType.Vehicle);
      expect(wrapper).toHaveAttribute(
        'data-vehicle-motion-type',
        vehicleMotionType,
      );
      expect(wrapper).toHaveAttribute(
        'data-vehicle-altitude',
        String(altitude),
      );
      expect(wrapper).toHaveAttribute(
        'aria-label',
        expect.stringContaining(`motion ${name}`),
      );
      expect(wrapper).toHaveAttribute(
        'aria-label',
        expect.stringContaining(`altitude ${altitude}`),
      );
      if (vehicleMotionType === VehicleMotionType.WiGE) {
        expect(screen.getByTestId('vehicle-altitude-badge')).toHaveTextContent(
          'ALT2',
        );
      }
    },
  );

  it('Aerospace → renders altitude badge text element', () => {
    const token = makeToken({
      unitType: TokenUnitType.Aerospace,
      altitude: 3,
      velocity: 5,
    });
    renderInSvg(<UnitTokenForType token={token} onClick={noop} />);
    const wrapper = screen.getByTestId('unit-token-unit-1');
    // AerospaceToken renders an altitude badge; the value "3" must appear in the SVG text.
    const texts = Array.from(wrapper.querySelectorAll('text')).map(
      (el) => el.textContent,
    );
    expect(texts.some((t) => t?.includes('3'))).toBe(true);
    expect(wrapper).toHaveAttribute('data-unit-type', TokenUnitType.Aerospace);
    expect(wrapper).toHaveAttribute('data-aerospace-altitude', '3');
    expect(wrapper).toHaveAttribute('data-aerospace-velocity', '5');
    expect(wrapper).toHaveAttribute(
      'aria-label',
      expect.stringContaining('altitude 3'),
    );
    expect(wrapper).toHaveAttribute(
      'aria-label',
      expect.stringContaining('velocity 5'),
    );
  });

  it('Infantry → renders trooper-count label text', () => {
    const token = makeToken({
      unitType: TokenUnitType.Infantry,
      infantryCount: 28,
      platoonCount: 1,
    });
    renderInSvg(<UnitTokenForType token={token} onClick={noop} />);
    const wrapper = screen.getByTestId('unit-token-unit-1');
    const texts = Array.from(wrapper.querySelectorAll('text')).map(
      (el) => el.textContent,
    );
    expect(texts.some((t) => t?.includes('28'))).toBe(true);
  });

  it('ProtoMech → renders proto-count indicator circles', () => {
    const token = makeToken({
      unitType: TokenUnitType.ProtoMech,
      protoCount: 5,
      isGlider: false,
      hasMainGun: false,
    });
    renderInSvg(<UnitTokenForType token={token} onClick={noop} />);
    // Only ProtoMechToken draws a lead pip.
    expect(screen.getByTestId('proto-pip-lead')).toBeInTheDocument();
  });

  it('BattleArmor standalone → renders pip cluster (circles), no ba-badge testid', () => {
    const token = makeToken({
      unitType: TokenUnitType.BattleArmor,
      trooperCount: 4,
    });
    renderInSvg(<UnitTokenForType token={token} onClick={noop} />);
    expect(screen.queryByTestId('ba-badge-unit-1')).toBeNull();
    const wrapper = screen.getByTestId('unit-token-unit-1');
    expect(wrapper.querySelectorAll('circle').length).toBeGreaterThan(0);
  });
});
