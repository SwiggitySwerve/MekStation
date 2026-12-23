import * as H from './UnitTokenForType.test-helpers';

const {
  Facing,
  GameEventType,
  GamePhase,
  GameSide,
  MovementType,
  React,
  TokenUnitType,
  UnitTokenForType,
  VehicleMotionType,
  act,
  fireEvent,
  flushRafFrame,
  installRafMock,
  makeEvent,
  makeToken,
  rafCallbacks,
  render,
  renderInSvg,
  screen,
  useAnimationQueue,
} = H;

type IGameEvent = H.IGameEvent;
type IUnitToken = H.IUnitToken;
describe('BattleArmor mounted-on-mech badge', () => {
  const noop = jest.fn();

  it('renders a mounted BA badge as a child of the host token', () => {
    const hostToken = makeToken({
      unitId: 'mech-host',
      unitType: TokenUnitType.Mech,
    });
    const baToken = makeToken({
      unitId: 'ba-1',
      unitType: TokenUnitType.BattleArmor,
      mountedOn: 'mech-host',
      position: { q: 2, r: 0 },
      trooperCount: 4,
    });

    renderInSvg(
      <>
        <UnitTokenForType
          token={hostToken}
          onClick={noop}
          allTokens={[hostToken, baToken]}
        />
        <UnitTokenForType
          token={baToken}
          onClick={noop}
          allTokens={[hostToken, baToken]}
        />
      </>,
    );

    const hostWrapper = screen.getByTestId('unit-token-mech-host');
    const baWrapper = screen.getByTestId('unit-token-ba-1');

    expect(hostWrapper).toContainElement(baWrapper);
    expect(hostWrapper).toHaveRole('group');
    expect(baWrapper).toHaveRole('group');
    expect(baWrapper).toHaveAccessibleName(/mounted on mech-host/);
    expect(screen.getByTestId('ba-badge-ba-1')).toBeInTheDocument();
    expect(baWrapper).toHaveAttribute(
      'data-unit-type',
      TokenUnitType.BattleArmor,
    );
    expect(baWrapper).toHaveAttribute('data-mounted-on', 'mech-host');
    expect(baWrapper).toHaveAttribute('data-passenger-host', 'mech-host');
    expect(baWrapper).toHaveAttribute('data-passenger-slot', 'shoulder');
    expect(baWrapper).toHaveAttribute('data-token-map-position', '0,0');
    expect(baWrapper).toHaveAttribute('data-token-source-position', '2,0');
    expect(baWrapper.getAttribute('transform')).toContain('translate(18, -18)');
    expect(baWrapper).toHaveAttribute(
      'aria-label',
      expect.stringContaining('mounted on mech-host'),
    );
    expect(baWrapper).toHaveAttribute(
      'aria-label',
      expect.stringContaining('passenger slot shoulder'),
    );
    expect(screen.getByTestId('ba-badge-ba-1')).toHaveAttribute(
      'data-ba-passenger-name',
      'Test Unit',
    );
  });

  it('uses passengerBadge host and slot metadata when provided', () => {
    const hostToken = makeToken({
      unitId: 'mech-host',
      unitType: TokenUnitType.Mech,
    });
    const baToken = makeToken({
      unitId: 'ba-back',
      unitType: TokenUnitType.BattleArmor,
      position: { q: 2, r: 0 },
      trooperCount: 2,
      passengerBadge: { hostTokenId: 'mech-host', slot: 'back' },
    });

    renderInSvg(
      <UnitTokenForType
        token={hostToken}
        onClick={noop}
        allTokens={[hostToken, baToken]}
      />,
    );

    const baWrapper = screen.getByTestId('unit-token-ba-back');
    expect(screen.getByTestId('unit-token-mech-host')).toContainElement(
      baWrapper,
    );
    expect(baWrapper).toHaveAttribute('data-passenger-host', 'mech-host');
    expect(baWrapper).toHaveAttribute('data-passenger-slot', 'back');
    expect(baWrapper).toHaveAttribute(
      'aria-label',
      expect.stringContaining('passenger slot back'),
    );
    expect(baWrapper.getAttribute('transform')).toContain('translate(-18, 18)');
    expect(screen.getByTestId('ba-badge-ba-back')).toHaveAttribute(
      'data-ba-passenger-troopers',
      '2',
    );
  });

  it.each(['hidden', 'lastKnown'] as const)(
    'never mounts or names a %s passenger with no recorded hex on a visible host',
    (fogStatus) => {
      const hostToken = makeToken({
        unitId: 'mech-host',
        unitType: TokenUnitType.Mech,
      });
      const visiblePassenger = makeToken({
        unitId: 'ba-seen',
        name: 'Seen Elementals',
        unitType: TokenUnitType.BattleArmor,
        mountedOn: 'mech-host',
        trooperCount: 4,
      });
      const secretPassenger = makeToken({
        unitId: 'ba-secret',
        name: 'Secret Elementals',
        unitType: TokenUnitType.BattleArmor,
        passengerBadge: { hostTokenId: 'mech-host', slot: 'back' },
        trooperCount: 3,
        fogStatus,
      });
      const allTokens = [hostToken, visiblePassenger, secretPassenger];

      const { container } = renderInSvg(
        <>
          <UnitTokenForType
            token={hostToken}
            onClick={noop}
            allTokens={allTokens}
          />
          <UnitTokenForType
            token={secretPassenger}
            onClick={noop}
            allTokens={allTokens}
          />
        </>,
      );

      const hostWrapper = screen.getByTestId('unit-token-mech-host');
      expect(hostWrapper).toHaveRole('group');
      const seenWrapper = screen.getByTestId('unit-token-ba-seen');
      expect(hostWrapper).toContainElement(seenWrapper);
      expect(seenWrapper).toHaveAccessibleName(/Seen Elementals/);
      expect(screen.getByTestId('ba-badge-ba-seen')).toBeInTheDocument();

      expect(screen.queryByTestId('unit-token-ba-secret')).toBeNull();
      expect(screen.queryByTestId('ba-badge-ba-secret')).toBeNull();
      expect(
        screen.queryByRole('group', { name: /Secret Elementals|ba-secret/ }),
      ).toBeNull();
      expect(container.innerHTML).not.toMatch(/Secret Elementals|ba-secret/);
    },
  );

  // @spec openspec/specs/tactical-map-interface/spec.md
  it('keeps only a neutral mark at the recorded hex when the passenger has left sight', () => {
    const host = makeToken({
      unitId: 'mech-host',
      unitType: TokenUnitType.Mech,
      position: { q: 4, r: 2 },
    });
    const passenger = makeToken({
      unitId: 'lost',
      name: 'Secret Elementals',
      unitType: TokenUnitType.BattleArmor,
      mountedOn: host.unitId,
      position: host.position,
      trooperCount: 3,
      fogStatus: 'lastKnown',
      lastKnownPosition: { q: 1, r: 0 },
    });
    const allTokens = [host, passenger];
    renderInSvg(
      <>
        <UnitTokenForType token={host} onClick={noop} allTokens={allTokens} />
        <UnitTokenForType
          token={passenger}
          onClick={noop}
          allTokens={allTokens}
        />
      </>,
    );
    const ghost = screen.getByTestId('unit-token-lost');
    expect(ghost).toContainElement(screen.getByTestId('unknown-contact-lost'));
    expect(ghost).toHaveAccessibleName(
      /Unknown contact; last known position 1,0/,
    );
    expect(ghost).toHaveAttribute('data-token-map-position', '1,0');
    expect(ghost).not.toHaveAttribute('data-token-source-position');
    expect(ghost).not.toHaveAttribute('data-passenger-host');
    expect(ghost).not.toHaveAttribute('data-unit-type');
    expect(ghost.innerHTML).not.toMatch(/Secret Elementals|mech-host/);
    expect(screen.getByTestId('unit-token-mech-host')).not.toContainElement(
      ghost,
    );
    expect(screen.queryByTestId('ba-badge-lost')).toBeNull();
  });

  it('BA without host token falls back to standalone rendering', () => {
    const baToken = makeToken({
      unitId: 'ba-orphan',
      unitType: TokenUnitType.BattleArmor,
      mountedOn: 'missing-mech',
      trooperCount: 4,
    });

    renderInSvg(
      <UnitTokenForType token={baToken} onClick={noop} allTokens={[baToken]} />,
    );

    // Host not found → standalone path renders the normal token wrapper.
    expect(screen.getByTestId('unit-token-ba-orphan')).toBeInTheDocument();
    expect(screen.queryByTestId('ba-badge-ba-orphan')).toBeNull();
  });
});
