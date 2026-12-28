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
  it('marks LOS-blocked LRM targets attackable when a friendly spotter has LOS', () => {
    renderLrmSpotterMap();

    const targetHex = screen.getByTestId('hex-5-0');
    expect(targetHex).toHaveAttribute('data-combat-los-state', 'blocked');
    expect(targetHex).toHaveAttribute(
      'data-combat-los-blocker-reason',
      expect.stringContaining('Blocked by light woods'),
    );
    expect(targetHex).toHaveAttribute('data-combat-valid-target', 'true');
    expect(targetHex).not.toHaveAttribute('data-combat-invalid-reason');
    expect(targetHex).toHaveAttribute('data-combat-indirect-fire', 'true');
    expect(targetHex).toHaveAttribute(
      'data-combat-indirect-spotter',
      'spotter',
    );
    expect(targetHex).toHaveAttribute('data-combat-indirect-basis', 'los');
    expect(targetHex).toHaveAttribute('data-combat-indirect-penalty', '1');
    expect(targetHex).toHaveAttribute(
      'data-combat-indirect-reason',
      'Indirect fire via spotter spotter (+1)',
    );
    expect(targetHex).toHaveAttribute(
      'aria-label',
      expect.stringContaining('Indirect fire via spotter spotter (+1)'),
    );
    expect(screen.getByTestId('hex-indirect-fire-badge-5-0')).toHaveTextContent(
      'IND',
    );
    expect(screen.getByTestId('hex-indirect-fire-badge-5-0')).toHaveAttribute(
      'aria-label',
      'Indirect fire via spotter spotter (+1)',
    );
    expect(screen.getByTestId('hex-indirect-fire-badge-5-0')).toHaveAttribute(
      'data-combat-indirect-badge-basis',
      'los',
    );

    fireEvent.mouseEnter(targetHex);
    const indirectFireRows = screen.getByTestId(
      'hex-combat-tooltip-indirect-fire',
    );
    expect(indirectFireRows).toHaveTextContent(
      'Indirect fire via spotter spotter (+1)',
    );
    expect(indirectFireRows).toHaveAttribute(
      'data-tactical-projection-source',
      'shared-tactical-map-projection',
    );
    expect(indirectFireRows).toHaveAttribute(
      'data-tactical-projection-channel',
      'combat',
    );
    expect(indirectFireRows).toHaveAttribute(
      'data-tactical-rules-surface',
      'combat',
    );
    expect(indirectFireRows).toHaveAttribute(
      'data-combat-indirect-fire',
      'true',
    );
    expect(indirectFireRows).toHaveAttribute(
      'data-combat-indirect-spotter',
      'spotter',
    );
    expect(indirectFireRows).toHaveAttribute(
      'data-combat-indirect-basis',
      'los',
    );
    expect(indirectFireRows).toHaveAttribute(
      'data-combat-indirect-penalty',
      '1',
    );
    expect(indirectFireRows).toHaveAttribute(
      'data-combat-indirect-reason',
      'Indirect fire via spotter spotter (+1)',
    );
    expect(indirectFireRows).toHaveAttribute(
      'data-combat-indirect-source-refs',
      expect.stringContaining(
        'combat:megamek:MegaMek combat target projection',
      ),
    );
    expect(indirectFireRows).toHaveAttribute(
      'data-combat-indirect-rule-refs',
      expect.stringContaining('combat:megamek:MegaMek Compute.java'),
    );
    expect(screen.getByTestId('hex-combat-tooltip-geometry')).toHaveTextContent(
      'LOS blocked; front arc',
    );
    expect(screen.getByTestId('hex-combat-tooltip-weapons')).toHaveTextContent(
      'Weapons: lrm-15-1',
    );
  });

  it('surfaces indirect-fire context in combined tactical hover explanations', () => {
    renderLrmSpotterMap({
      movementRange: [
        {
          hex: { q: 5, r: 0 },
          mpCost: 5,
          terrainCost: 0,
          elevationDelta: 0,
          elevationCost: 0,
          heatGenerated: 0,
          movementMode: 'walk',
          reachable: true,
          movementType: MovementType.Walk,
        },
      ],
    });

    const targetHex = screen.getByTestId('hex-5-0');
    expect(targetHex).toHaveAttribute(
      'data-tactical-projection-intent',
      'movement-combat',
    );

    fireEvent.mouseEnter(targetHex);

    const indirectFireRows = screen.getByTestId(
      'hex-tactical-tooltip-combat-indirect-fire',
    );
    expect(indirectFireRows).toHaveTextContent(
      'Indirect fire via spotter spotter (+1)',
    );
    expect(indirectFireRows).toHaveAttribute(
      'data-combat-indirect-spotter',
      'spotter',
    );
    expect(indirectFireRows).toHaveAttribute(
      'data-combat-indirect-basis',
      'los',
    );
    expect(indirectFireRows).toHaveAttribute(
      'data-combat-indirect-penalty',
      '1',
    );
    expect(indirectFireRows).toHaveAttribute(
      'data-tactical-projection-source',
      'shared-tactical-map-projection',
    );
    expect(indirectFireRows).toHaveAttribute(
      'data-combat-indirect-rule-refs',
      expect.stringContaining('combat:megamek:MegaMek Compute.java'),
    );
  });
});
