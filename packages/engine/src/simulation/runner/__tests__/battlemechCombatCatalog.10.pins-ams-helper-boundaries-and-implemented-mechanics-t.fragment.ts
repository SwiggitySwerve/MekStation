import {
  allWeaponCatalogItems,
  electronicsItems,
  itemText,
  miscellaneousItems,
} from './battlemechCombatCatalog.test-helpers';

it('finds no AMS bay or multi-use AMS in the official catalogs', () => {
  const officialEquipmentItems = [
    ...allWeaponCatalogItems,
    ...electronicsItems,
    ...miscellaneousItems,
  ];
  const amsBayCatalogItems = officialEquipmentItems.filter((item) =>
    /\b(?:ams|anti[-\s]?missile)\s*bay\b|amsbay/i.test(itemText(item)),
  );
  const multiUseAMSCatalogItems = officialEquipmentItems.filter((item) =>
    /multi[-\s]?use.*(?:ams|anti[-\s]?missile)|(?:ams|anti[-\s]?missile).*multi[-\s]?use|amsMultiUse/i.test(
      itemText(item),
    ),
  );

  expect(amsBayCatalogItems).toEqual([]);
  expect(multiUseAMSCatalogItems).toEqual([]);
});
