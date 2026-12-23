import {
  SUPPORTED_PHYSICAL_WEAPON_ATTACK_TYPES,
  ids,
  physicalWeaponItems,
} from './battlemechCombatCatalog.test-helpers';
import { SLOT_ONLY_PHYSICAL_ATTACK_TYPES } from './physicalWeaponCatalogBoundary.test-helpers';

it('tracks official physical catalog entries against runtime attack support', () => {
  expect([...SUPPORTED_PHYSICAL_WEAPON_ATTACK_TYPES].sort()).toEqual(
    [
      ...ids(physicalWeaponItems).filter(
        (id) => id !== 'claws' && id !== 'talons',
      ),
      ...SLOT_ONLY_PHYSICAL_ATTACK_TYPES,
    ].sort(),
  );
});
