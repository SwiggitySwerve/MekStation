import type {
  IFullUnit,
  IHydratedUnitData,
} from './atlasHydration.test-helpers';

import {
  ATLAS_CANONICAL_HEAT_SINKS,
  ATLAS_CANONICAL_TOTAL_ARMOR,
  ATLAS_TONNAGE,
  AttackAI,
  CriticalEffectType,
  DEFAULT_COMPONENT_DAMAGE,
  Facing,
  FiringArc,
  GameSide,
  GroundMotionType,
  LOCUST_CANONICAL_TOTAL_ARMOR,
  LOCUST_TONNAGE,
  WEAPON_CATALOG_FILES,
  buildWeaponLookupFromCatalogFiles,
  calculateCommandConsoleInitiativeBonus,
  runnerConstruction,
  createMinimalUnitState,
  getNodeCanonicalUnitService,
  hydrateActiveProbesFromFullUnit,
  hydrateArmorFromFullUnit,
  hydrateC3EquipmentFromFullUnit,
  hydrateClawStateFromFullUnit,
  hydrateCriticalSlotManifestFromFullUnit,
  hydrateECMSuitesFromFullUnit,
  hydrateEdgePointsFromFullUnit,
  hydrateHasMASCFromFullUnit,
  hydrateHasStealthArmorFromFullUnit,
  hydrateHasSuperchargerFromFullUnit,
  hydrateHasTSMFromFullUnit,
  hydrateHeatSinksFromFullUnit,
  hydrateInitiativeEquipmentFromFullUnit,
  adaptUnitFromData,
  toMovementCapability,
  hydratePartialWingJumpBonusFromFullUnit,
  hydratePilotAbilitiesFromFullUnit,
  hydrateStructureFromFullUnit,
  hydrateTalonStateFromFullUnit,
  hydrateTargetingComputerEquipmentFromFullUnit,
  resolveCatalogDamage,
  resolveCriticalHits,
  toCatalogAIUnitState,
  weaponLookup,
} from './atlasHydration.test-helpers';

it('hydrates prototype Artemis IV guidance from matching FCS and Artemis-capable ammo', () => {
  const prototypeUnit: IFullUnit = {
    id: 'synthetic-prototype-artemis-iv',
    chassis: 'Synthetic',
    variant: 'Prototype Artemis IV',
    tonnage: 50,
    techBase: 'Inner Sphere',
    era: '3050',
    unitType: 'BattleMech',
    equipment: [{ id: 'srm-6', location: 'RIGHT_TORSO' }],
    criticalSlots: {
      RIGHT_TORSO: [
        'IS SRM 6',
        'ISArtemisIVProto',
        'IS Ammo SRM-6 Artemis-capable',
      ],
    },
  };

  const weapons = adaptUnitFromData(prototypeUnit).weapons;

  expect(weapons).toHaveLength(1);
  expect(weapons[0].hasPrototypeArtemisIV).toBe(true);
  expect(weapons[0].hasArtemisIV).toBeUndefined();
  expect(weapons[0].hasArtemisV).toBeUndefined();
});

it('hydrates Artemis V guidance from matching FCS and Artemis V-capable ammo', async () => {
  const service = getNodeCanonicalUnitService();
  const fullUnit = await service.getById('alpha-wolf-b');
  expect(fullUnit).not.toBeNull();
  if (!fullUnit) return;

  const weapons = adaptUnitFromData(fullUnit).weapons;
  const srmLaunchers = weapons.filter((weapon) => /srm\s*6/i.test(weapon.name));

  expect(srmLaunchers).toHaveLength(2);
  expect(srmLaunchers.every((weapon) => weapon.hasArtemisV)).toBe(true);
  expect(srmLaunchers.every((weapon) => !weapon.hasArtemisIV)).toBe(true);
  expect(srmLaunchers.every((weapon) => !weapon.hasPrototypeArtemisIV)).toBe(
    true,
  );
});

it('hydrates Atlas armor: per-location map sums to 304 across 11 locations', async () => {
  const service = getNodeCanonicalUnitService();
  const fullUnit = await service.getById('atlas-as7-d');
  expect(fullUnit).not.toBeNull();
  if (!fullUnit) return;

  const { armor, totalArmor, locationCount } =
    hydrateArmorFromFullUnit(fullUnit);

  expect(totalArmor).toBe(ATLAS_CANONICAL_TOTAL_ARMOR);
  // Atlas has 11 distinct armor slots: HD, CT, CT_rear, LT, LT_rear,
  // RT, RT_rear, LA, RA, LL, RL.
  expect(locationCount).toBe(11);

  // Spot-check the canonical per-location values.
  expect(armor.head).toBe(9);
  expect(armor.center_torso).toBe(47);
  expect(armor.center_torso_rear).toBe(14);
  expect(armor.left_torso).toBe(32);
  expect(armor.left_torso_rear).toBe(10);
  expect(armor.right_torso).toBe(32);
  expect(armor.right_torso_rear).toBe(10);
  expect(armor.left_arm).toBe(34);
  expect(armor.right_arm).toBe(34);
  expect(armor.left_leg).toBe(41);
  expect(armor.right_leg).toBe(41);
});

it('hydrates Atlas internal structure: 100t profile (HD=3, CT=31, ST=21, arm=17, leg=21)', async () => {
  const service = getNodeCanonicalUnitService();
  const fullUnit = await service.getById('atlas-as7-d');
  expect(fullUnit).not.toBeNull();
  if (!fullUnit) return;

  const { structure, totalStructure } = hydrateStructureFromFullUnit(fullUnit);
  // 3 + 31 + 21*2 + 17*2 + 21*2 = 3 + 31 + 42 + 34 + 42 = 152.
  expect(totalStructure).toBe(152);
  expect(structure.head).toBe(3);
  expect(structure.center_torso).toBe(31);
  expect(structure.left_torso).toBe(21);
  expect(structure.right_torso).toBe(21);
  expect(structure.left_arm).toBe(17);
  expect(structure.right_arm).toBe(17);
  expect(structure.left_leg).toBe(21);
  expect(structure.right_leg).toBe(21);
});

it('hydrates Atlas heat sinks from the catalog', async () => {
  const service = getNodeCanonicalUnitService();
  const fullUnit = await service.getById('atlas-as7-d');
  expect(fullUnit).not.toBeNull();
  if (!fullUnit) return;

  const heatSinks = hydrateHeatSinksFromFullUnit(fullUnit);

  expect(heatSinks).toEqual({
    count: ATLAS_CANONICAL_HEAT_SINKS,
    kind: 'single',
  });
});
