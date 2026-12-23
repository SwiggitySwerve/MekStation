import {
  SUPPORTED_PHYSICAL_WEAPON_ATTACK_TYPES,
  ids,
  physicalWeaponItems,
} from './battlemechCombatCatalog.test-helpers';

it('tracks official physical catalog entries against runtime attack support', () => {
  expect([...SUPPORTED_PHYSICAL_WEAPON_ATTACK_TYPES].sort()).toEqual(
    ids(physicalWeaponItems).filter((id) => id !== 'claws' && id !== 'talons'),
  );
});
