import * as H from './HexMapDisplay.combatProjection.test-helpers';

const {
  Facing,
  FiringArc,
  GamePhase,
  GameSide,
  GameStatus,
  HEX_COLORS,
  HexMapDisplay,
  MovementType,
  TerrainType,
  TokenUnitType,
  addC3Network,
  createAerospaceCombatState,
  createC3MasterSlaveNetwork,
  createC3Unit,
  createEmptyC3State,
  fireEvent,
  getToHitModifierRow,
  makeAerospaceCombatState,
  makeC3CombatState,
  makeCombatState,
  makeToken,
  makeWeapon,
  render,
  screen,
} = H;

type IGameState = H.IGameState;
type IUnitToken = H.IUnitToken;
type IWeaponStatus = H.IWeaponStatus;
describe('HexMapDisplay combat projection', () => {
  it('withholds unobserved targets entirely instead of locating a blocked target', () => {
    const selected = makeToken({
      unitId: 'selected',
      isSelected: true,
      position: { q: 0, r: 0 },
    });
    const hiddenEnemy = makeToken({
      unitId: 'enemy-hidden',
      side: GameSide.Opponent,
      position: { q: 2, r: 0 },
      fogStatus: 'hidden',
    });

    render(
      <HexMapDisplay
        mapId="combat-map"
        radius={2}
        tokens={[selected, hiddenEnemy]}
        selectedHex={null}
        unitWeapons={{ selected: [makeWeapon()] }}
      />,
    );

    const hiddenHex = screen.getByTestId('hex-2-0');
    expect(hiddenHex).toHaveAttribute('data-combat-target-visibility', 'none');
    expect(hiddenHex).not.toHaveAttribute('data-combat-valid-target');
    expect(hiddenHex).toHaveAttribute('data-combat-target-ids', '');
    expect(hiddenHex).toHaveAttribute('data-combat-visible-target-ids', '');
    expect(hiddenHex).toHaveAttribute('data-combat-obscured-target-ids', '');
    expect(hiddenHex).not.toHaveAttribute(
      'data-combat-visibility-blocked-reason',
    );
    expect(hiddenHex).not.toHaveAttribute(
      'data-combat-invalid-reason',
      'TargetNotVisible',
    );
    expect(screen.queryByTestId('hex-combat-visibility-badge-2-0')).toBeNull();
    expect(screen.queryByTestId('hex-combat-invalid-badge-2-0')).toBeNull();
    expect(document.body.innerHTML).not.toContain('enemy-hidden');
  });

  it('keeps visible targets attackable on a mixed visible and fog-contact hex', () => {
    const selected = makeToken({
      unitId: 'selected',
      isSelected: true,
      position: { q: 0, r: 0 },
    });
    const visibleEnemy = makeToken({
      unitId: 'enemy-visible',
      side: GameSide.Opponent,
      position: { q: 2, r: 0 },
    });
    const hiddenContact = makeToken({
      unitId: 'enemy-hidden',
      side: GameSide.Opponent,
      position: { q: -1, r: 1 },
      lastKnownPosition: { q: 2, r: 0 },
      fogStatus: 'lastKnown',
    });

    render(
      <HexMapDisplay
        mapId="combat-map"
        radius={2}
        tokens={[selected, visibleEnemy, hiddenContact]}
        selectedHex={null}
        unitWeapons={{ selected: [makeWeapon()] }}
      />,
    );

    const targetHex = screen.getByTestId('hex-2-0');
    expect(targetHex).toHaveAttribute('data-combat-valid-target', 'true');
    expect(targetHex).not.toHaveAttribute('data-combat-invalid-reason');
    expect(targetHex).toHaveAttribute('data-combat-target-visibility', 'mixed');
    expect(targetHex).toHaveAttribute(
      'data-combat-visible-target-ids',
      'enemy-visible',
    );
    expect(targetHex).toHaveAttribute(
      'data-combat-obscured-target-ids',
      'enemy-hidden',
    );
    expect(targetHex).toHaveAttribute(
      'data-combat-target-ids',
      'enemy-visible,enemy-hidden',
    );
    const mixedVisibilityBadge = screen.getByTestId(
      'hex-combat-visibility-badge-2-0',
    );
    expect(mixedVisibilityBadge).toHaveTextContent('MIX');
    expect(mixedVisibilityBadge).toHaveAttribute(
      'data-combat-visibility-badge-state',
      'mixed',
    );
    expect(mixedVisibilityBadge).toHaveAttribute(
      'data-combat-visibility-badge-reason',
      'Target visibility mixed',
    );
  });
});
