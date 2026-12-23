/** Vehicles with six armor sides cannot enter a battle, and the player is told. */
import {
  catalogBattle,
  catalogUnitFiles,
  readCatalogUnit,
} from './catalogBattle';

const files = catalogUnitFiles('vehicles');
const sixSided = files.filter((file) =>
  JSON.stringify(readCatalogUnit(file)).includes('"FRONT_RIGHT"'),
);

it('refuses all 37 catalog vehicles with six sides by name', () => {
  expect(sixSided).toHaveLength(37);
  for (const file of sixSided) {
    expect(() => catalogBattle(file, 6)).toThrow(
      /has six armor sides, and battles cannot use vehicles that large yet/,
    );
  }
});

it('starts a battle with an ordinary heavy vehicle', () => {
  const { attacker } = catalogBattle(
    'vehicles/Demolisher Heavy Tank (Defensive)',
    6,
  );
  expect(attacker.vehicleInit?.armor).toHaveProperty('Left');
});
