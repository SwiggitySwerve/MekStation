import * as H from './HexMapDisplay.combatProjection.test-helpers';

const {
  GameSide,
  HexMapDisplay,
  MovementType,
  TerrainType,
  fireEvent,
  makeCombatState,
  makeToken,
  makeWeapon,
  render,
  screen,
  renderLrmSpotterMap,
} = H;

describe('HexMapDisplay combat projection', () => {
  it('explains Forward Observer cancellation on LOS-blocked indirect-fire targets', () => {
    renderLrmSpotterMap({
      spotterState: {
        movementThisTurn: MovementType.Walk,
        pilotSpas: ['forward_observer'],
      },
    });

    const targetHex = screen.getByTestId('hex-5-0');
    expect(targetHex).toHaveAttribute('data-combat-valid-target', 'true');
    expect(targetHex).toHaveAttribute('data-combat-indirect-fire', 'true');
    expect(targetHex).toHaveAttribute('data-combat-indirect-penalty', '1');
    expect(targetHex).toHaveAttribute(
      'data-combat-indirect-forward-observer',
      'true',
    );
    expect(targetHex).toHaveAttribute(
      'data-combat-indirect-penalty-cancelled',
      '1',
    );
    expect(targetHex).toHaveAttribute(
      'data-combat-indirect-reason',
      'Indirect fire via spotter spotter (+1); Forward Observer cancels walked spotter penalty',
    );
    expect(screen.getByTestId('hex-indirect-fire-badge-5-0')).toHaveAttribute(
      'data-combat-indirect-badge-forward-observer',
      'true',
    );

    fireEvent.mouseEnter(targetHex);
    const indirectFireRows = screen.getByTestId(
      'hex-combat-tooltip-indirect-fire',
    );
    expect(indirectFireRows).toHaveTextContent(
      'Indirect fire via spotter spotter (+1); Forward Observer cancels walked spotter penalty',
    );
    expect(indirectFireRows).toHaveAttribute(
      'data-combat-indirect-forward-observer',
      'true',
    );
    expect(indirectFireRows).toHaveAttribute(
      'data-combat-indirect-penalty-cancelled',
      '1',
    );
  });
});
