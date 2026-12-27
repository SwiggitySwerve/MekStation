import * as H from './UnitTokenForType.test-helpers';

const {
  GameEventType,
  React,
  TokenUnitType,
  UnitTokenForType,
  makeEvent,
  makeToken,
  renderInSvg,
  screen,
} = H;

describe('UnitTokenForType event projection', () => {
  it('passes destroyed state from token.isDestroyed to the renderer', () => {
    const token = makeToken({
      unitType: TokenUnitType.Mech,
      isDestroyed: true,
    });
    renderInSvg(<UnitTokenForType token={token} onClick={jest.fn()} />);
    expect(screen.getByTestId('unit-destroyed-overlay')).toBeInTheDocument();
  });

  it('projects heat events into token heat and ammo-risk visuals', () => {
    const token = makeToken({ unitId: 'hot-mech' });
    renderInSvg(
      <UnitTokenForType
        token={token}
        onClick={jest.fn()}
        events={[
          makeEvent(GameEventType.HeatGenerated, {
            unitId: 'hot-mech',
            amount: 10,
            source: 'firing',
            previousTotal: 8,
            newTotal: 19,
            ammoExplosionRisk: true,
          }),
        ]}
      />,
    );

    expect(screen.getByTestId('heat-glow')).toHaveAttribute(
      'data-heat-threshold',
      'overheat',
    );
    expect(screen.getByTestId('ammo-explosion-aura')).toHaveAttribute(
      'data-risk-heat',
      '19',
    );
  });

  it.each([
    [
      'keeps shutdown visible after a failed startup attempt',
      'shutdown-mech',
      5,
      false,
      true,
      'failure',
    ],
    [
      'clears shutdown after a successful startup attempt',
      'restarted-mech',
      8,
      true,
      false,
      'success',
    ],
  ])('%s', (_title, unitId, roll, success, overlayShown, outcome) => {
    const token = makeToken({ unitId });
    renderInSvg(
      <UnitTokenForType
        token={token}
        onClick={jest.fn()}
        events={[
          makeEvent(
            GameEventType.ShutdownCheck,
            {
              unitId,
              heatLevel: 18,
              targetNumber: 6,
              roll: 4,
              shutdownOccurred: true,
            },
            1,
          ),
          makeEvent(
            GameEventType.StartupAttempt,
            { unitId, targetNumber: 6, roll, success },
            2,
          ),
        ]}
      />,
    );

    expect(screen.queryByTestId('shutdown-overlay') !== null).toBe(
      overlayShown,
    );
    expect(screen.getByTestId('startup-pulse')).toHaveAttribute(
      'data-outcome',
      outcome,
    );
  });
});
