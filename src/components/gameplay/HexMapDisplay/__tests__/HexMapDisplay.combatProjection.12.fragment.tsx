import { hexagonOf } from '@/utils/gameplay/boardShape';

import * as H from './HexMapDisplay.combatProjection.test-helpers';

const {
  GameSide,
  HexMapDisplay,
  TerrainType,
  TokenUnitType,
  makeCombatState,
  makeToken,
  makeWeapon,
  render,
  screen,
} = H;

/** A medium laser firing at a vehicle two hexes away over one terrain hex. */
function renderVehicleTarget(
  coordinate: { q: number; r: number },
  type: H.TerrainType,
) {
  const selected = makeToken({
    unitId: 'selected',
    isSelected: true,
    position: { q: 0, r: 0 },
  });
  const enemy = makeToken({
    unitId: 'enemy',
    side: GameSide.Opponent,
    position: { q: 2, r: 0 },
    unitType: TokenUnitType.Vehicle,
  });

  render(
    <HexMapDisplay
      mapId="combat-map"
      size={hexagonOf(2)}
      tokens={[selected, enemy]}
      selectedHex={null}
      unitWeapons={{ selected: [makeWeapon()] }}
      combatState={makeCombatState({
        selected: {
          side: GameSide.Player,
          position: { q: 0, r: 0 },
        },
        enemy: {
          side: GameSide.Opponent,
          position: { q: 2, r: 0 },
        },
      })}
      hexTerrain={[
        {
          coordinate,
          elevation: 0,
          features: [{ type, level: 1 }],
        },
      ]}
    />,
  );
}

function expectNoVehicleCover(targetHex: HTMLElement) {
  expect(targetHex).toHaveAttribute('data-combat-valid-target', 'true');
  expect(targetHex).toHaveAttribute(
    'data-combat-target-partial-cover',
    'false',
  );
  expect(targetHex).toHaveAttribute('data-combat-cover-modifier', '0');
  expect(targetHex).not.toHaveAttribute('data-combat-cover-reason');
  expect(targetHex).toHaveAttribute('data-combat-to-hit-number', '4');
  expect(targetHex.getAttribute('data-combat-to-hit-modifiers')).not.toContain(
    'Partial Cover:1',
  );
}

describe('HexMapDisplay combat projection', () => {
  it('does not project adjacent horizontal cover for vehicle targets', () => {
    renderVehicleTarget({ q: 1, r: 0 }, TerrainType.Building);

    const targetHex = screen.getByTestId('hex-2-0');
    expect(targetHex).toHaveAttribute('data-combat-los-state', 'clear');
    expectNoVehicleCover(targetHex);
  });

  it('does not project partial-water cover for vehicle targets', () => {
    renderVehicleTarget({ q: 2, r: 0 }, TerrainType.Water);

    const targetHex = screen.getByTestId('hex-2-0');
    expectNoVehicleCover(targetHex);
    expect(screen.queryByTestId('hex-cover-badge-2-0')).not.toBeInTheDocument();
  });

  it('projects active target water cover on the map when multiple targets share a hex', () => {
    const selected = makeToken({
      unitId: 'selected',
      isSelected: true,
      position: { q: 0, r: 0 },
    });
    const mechTarget = makeToken({
      unitId: 'mech-target',
      side: GameSide.Opponent,
      position: { q: 2, r: 0 },
      unitType: TokenUnitType.Mech,
    });
    const vehicleTarget = makeToken({
      unitId: 'vehicle-target',
      side: GameSide.Opponent,
      position: { q: 2, r: 0 },
      unitType: TokenUnitType.Vehicle,
    });

    render(
      <HexMapDisplay
        mapId="combat-map"
        size={hexagonOf(2)}
        tokens={[selected, mechTarget, vehicleTarget]}
        selectedHex={null}
        targetUnitId="vehicle-target"
        unitWeapons={{ selected: [makeWeapon()] }}
        combatState={makeCombatState({
          selected: {
            side: GameSide.Player,
            position: { q: 0, r: 0 },
          },
          'mech-target': {
            side: GameSide.Opponent,
            position: { q: 2, r: 0 },
          },
          'vehicle-target': {
            side: GameSide.Opponent,
            position: { q: 2, r: 0 },
          },
        })}
        hexTerrain={[
          {
            coordinate: { q: 2, r: 0 },
            elevation: 0,
            features: [{ type: TerrainType.Water, level: 1 }],
          },
        ]}
      />,
    );

    const targetHex = screen.getByTestId('hex-2-0');
    expect(targetHex).toHaveAttribute(
      'data-combat-target-ids',
      'mech-target,vehicle-target',
    );
    expect(targetHex).toHaveAttribute(
      'data-combat-visible-target-ids',
      'vehicle-target',
    );
    expectNoVehicleCover(targetHex);
    expect(screen.queryByTestId('hex-cover-badge-2-0')).not.toBeInTheDocument();
  });
});
