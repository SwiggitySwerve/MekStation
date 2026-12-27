import {
  itMatchesCatalogValues,
  type CatalogValueRow,
} from './equipmentCatalog.test-helpers';

// Catalog sweep batch 5: existing values corrected to pinned MegaMek 48fcb2f6.
// Each row is [field, Java value, Java source under megamek/common/].
const cases: Record<string, Record<string, CatalogValueRow[]>> = {
  'weapons/missile-srm.json': {
    'clan-srm-1': [['ammoPerTon', 100, 'equipment/AmmoType.java:9910']],
    'clan-srm-3': [['ammoPerTon', 100, 'equipment/AmmoType.java:9970']],
    'clan-srm-5': [['ammoPerTon', 100, 'equipment/AmmoType.java:10030']],
  },
  'miscellaneous/defensive.json': {
    'reactive-armor': [
      ['introductionYear', 3063, 'equipment/ArmorType.java:813'],
    ],
  },
  'weapons/missile-other.json': {
    'rl-5': [
      ['weight', 0.125, 'weapons/battleArmor/innerSphere/barl/ISBARL5.java:69'],
      [
        'criticalSlots',
        4,
        'weapons/battleArmor/innerSphere/barl/ISBARL5.java:70',
      ],
    ],
  },
};

describe('equipment catalog batch 5 matches pinned Java', () => {
  itMatchesCatalogValues(cases);
});
