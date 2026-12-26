/** The structure of each location of a catalog 'Mech, as a battle reads it. */
import type { CatalogUnitFile } from './catalogBattle';

import { catalogBattle, readCatalogUnit } from './catalogBattle';

const TEMAX = 'battlemechs/5-civil-war/standard/Temax Cat Ninjabolt TMC-NB';

const structureOf = (unit: string | CatalogUnitFile) => {
  const { session, attacker } = catalogBattle(unit, 10);
  return session.getSession().currentState.units[attacker.id]
    .structureTypeByLocation;
};

const everywhere = (type: string) => ({
  head: type,
  center_torso: type,
  left_torso: type,
  right_torso: type,
  left_arm: type,
  right_arm: type,
  left_leg: type,
  right_leg: type,
});

it.each([
  ['6-dark-age/advanced/Hunchback HBK-7R', everywhere('reinforced')],
  ['4-clan-invasion/standard/Zeus-X ZEU-X', everywhere('composite')],
  // A quad; its front legs are the arms of a battle.
  ['6-dark-age/standard/Antlion LK-3D', everywhere('reinforced')],
  ['2-star-league/standard/Atlas AS7-D', undefined],
])('%s', (file, expected) => {
  expect(structureOf(`battlemechs/${file}`)).toEqual(expected);
});

it("a FrankenMek has each location's own", () => {
  const unit = readCatalogUnit(TEMAX) as CatalogUnitFile & {
    readonly structure: { readonly typeByLocation?: Record<string, string> };
  };
  expect(structureOf(TEMAX)).toBeUndefined();
  expect(
    structureOf({
      ...unit,
      structure: {
        ...unit.structure,
        typeByLocation: {
          ...unit.structure.typeByLocation,
          LEFT_ARM: 'REINFORCED',
          RIGHT_LEG: 'COMPOSITE',
        },
      },
    } as unknown as CatalogUnitFile),
  ).toEqual({ left_arm: 'reinforced', right_leg: 'composite' });
});
