import { AvailabilityRating } from '@/types/campaign/acquisition/acquisitionTypes';
import { CampaignType } from '@/types/campaign/CampaignType';
import { createDefaultCampaignOptions } from '@/types/campaign/createDefaultCampaignOptions';
import {
  campaignOptionSections,
  campaignOptionsWith,
} from '@/types/campaign/options/workingOptions';

import {
  orderableParts,
  partOrderRefusal,
  savedOrderRefusal,
} from '../orderableParts';

const campaign = (
  options: Partial<ReturnType<typeof createDefaultCampaignOptions>> = {},
  year = 3025,
) => ({
  campaignType: CampaignType.MERCENARY,
  factionId: 'mercenary',
  currentDate: new Date(`${year}-01-01T00:00:00.000Z`),
  options: {
    ...createDefaultCampaignOptions(),
    useAcquisitionSystem: true,
    ...options,
  },
});

const ids = (...args: Parameters<typeof campaign>): readonly string[] =>
  orderableParts(campaign(...args)).map(({ partId }) => partId);

it('limits by technology level, as the Options page sets it', () => {
  const base = campaign();
  const options = campaignOptionsWith(base.options, 'techLevel', 0);
  expect(ids(options)).toContain('medium-laser');
  expect(ids(options)).not.toContain('er-large-laser');
  expect(ids()).toContain('er-large-laser');
});

it('takes a part level from MegaMek, not from the catalog mark', () => {
  // The catalog marks all three unofficial.
  const standard = ids({ techLevel: 1 }, 3140);
  expect(standard).toContain('case');
  expect(standard).toContain('artemisiv');
  expect(standard).not.toContain('risclaserpulsemodule');
  expect(ids({ techLevel: 0 }, 3140)).not.toContain('case');
  expect(ids({ techLevel: 3 }, 3140)).toContain('risclaserpulsemodule');
});

// MekHQ e7adc2c6f Campaign.java:4853, CampaignOptions.java:76-77: Unofficial is
// a level of its own, above the Experimental a campaign starts with.
it('keeps unofficial parts and rounds from a campaign below Unofficial', () => {
  const unofficial = [
    'gac-2',
    'ac-10i',
    'ac-15',
    'ammo-stores-0-ammo-gac-2',
    'thbangelecmsuite',
  ];
  const listed = ids({}, 3140);
  const chosen = ids({ techLevel: 4 }, 3140);
  for (const id of unofficial) expect(chosen).toContain(id);
  expect(listed.filter((id) => unofficial.includes(id))).toEqual([]);
  // A save from before the limits counted never chose a level, so has none.
  const old = ids({ partLimitsCount: false, techLevel: 0 }, 3140);
  for (const id of unofficial) expect(old).toContain(id);
  expect(old).toContain('er-large-laser');
});

it('offers Unofficial on the Options page', () => {
  const field = campaignOptionSections(campaign().options)
    .flatMap((section) => section.fields)
    .find(({ id }) => id === 'techLevel');
  expect(field?.choices).toContainEqual({ value: 4, label: 'Unofficial' });
});

// MegaMek 48fcb2f64 gives a gun and its rounds the prototype year, five years
// earlier where it is approximate (TechAdvancement.java:720-735): ISGAC2.java,
// ISLAC10.java, ISTHBLB2XAC.java, ISTHBUAC2.java, ISTHBUAC20.java,
// ISRailGun.java, and their `create...Ammo` in AmmoType.java. The rounds of the
// Ultra AC/20 (THB) come two years before the gun.
it.each([
  ['gac-2', 'ammo-gac-2', 3055, 3055],
  ['gac-4', 'ammo-gac-4', 3055, 3055],
  ['gac-6', 'ammo-gac-6', 3055, 3055],
  ['gac-8', 'ammo-gac-8', 3055, 3055],
  ['lac-2', 'ammo-lac-2', 3057, 3057],
  ['lac-5', 'ammo-lac-5', 3057, 3057],
  ['lac-10', 'ammo-lac-10', 3057, 3057],
  ['lac-20', 'ammo-lac-20', 3057, 3057],
  ['lb-2-x-ac-thb', 'lb-2-x-ac-ammo-thb', 3050, 3050],
  ['lb-2-x-ac-thb', 'lb-2-x-cluster-ammo-thb', 3050, 3050],
  ['lb-5-x-ac-thb', 'lb-5-x-ac-ammo-thb', 3050, 3050],
  ['lb-5-x-ac-thb', 'lb-5-x-cluster-ammo-thb', 3050, 3050],
  ['lb-20-x-ac-thb', 'lb-20-x-ac-ammo-thb', 3050, 3050],
  ['lb-20-x-ac-thb', 'lb-20-x-cluster-ammo-thb', 3050, 3050],
  ['ultra-ac-2-thb', 'ultra-ac-2-ammo-thb', 3050, 3050],
  ['ultra-ac-10-thb', 'ultra-ac-10-ammo-thb', 3050, 3050],
  ['ultra-ac-20-thb', 'ultra-ac-20-ammo-thb', 3052, 3050],
  ['rail-gun', 'rail-gun-ammo', 3046, 3046],
])(
  'sells %s and %s from their years on, limited by year',
  (gun, round, gunYear, roundYear) => {
    const limited = { techLevel: 4, limitByYear: true };
    for (const [part, first] of [
      [gun, gunYear],
      [`ammo-stores-0-${round}`, roundYear],
    ] as const) {
      expect(ids(limited, first - 1)).not.toContain(part);
      expect(ids(limited, first)).toContain(part);
    }
  },
);

describe('introduction years by faction', () => {
  const on = { factionIntroductionYears: true };
  const liao = (options: typeof on | object, year: number) => ({
    ...campaign(options, year),
    campaignType: CampaignType.HOUSE_COMMAND,
    factionId: 'Liao',
  });

  it('gives the plasma rifle to its maker first, to others eight years on', () => {
    // Capellan prototype of 3056; production, theirs too, only in 3068.
    expect(partOrderRefusal(liao(on, 3056), 'plasma-rifle')).toBeUndefined();
    expect(partOrderRefusal(liao(on, 3055), 'plasma-rifle')).toContain(
      'not made before 3056',
    );
    expect(partOrderRefusal(campaign(on, 3063), 'plasma-rifle')).toContain(
      'not made before 3064',
    );
    expect(
      partOrderRefusal(campaign(on, 3064), 'plasma-rifle'),
    ).toBeUndefined();
  });

  it('changes nothing for an older campaign, which has no such option', () => {
    const { factionIntroductionYears: _off, ...older } = campaign().options;
    for (const year of [2500, 3025, 3055, 3060, 3064, 3140]) {
      const before = { ...campaign({}, year), options: older };
      expect(orderableParts(before)).toEqual(
        orderableParts(campaign({}, year)),
      );
    }
    // It has the rifle in the catalog's year, whoever it is.
    expect(ids({}, 3061)).toEqual(
      orderableParts(liao({}, 3061)).map(({ partId }) => partId),
    );
  });
});

describe('a part level that changes with the year', () => {
  const variable = { variableTechLevel: true, techLevel: 1 };

  it('is Advanced until the part is common', () => {
    // Snub-Nose PPC: built from 2779, common from 3068.
    expect(ids({ techLevel: 1 }, 3025)).toContain('snub-nose-ppc');
    expect(ids(variable, 3025)).not.toContain('snub-nose-ppc');
    expect(ids({ ...variable, techLevel: 2 }, 3025)).toContain('snub-nose-ppc');
    expect(ids(variable, 3068)).toContain('snub-nose-ppc');
  });

  it('refuses a part nobody has built yet, but not before the first Mech', () => {
    const open = { limitByYear: false, techLevel: 3 };
    expect(ids(open, 3025)).toContain('risclaserpulsemodule');
    const on = { ...open, variableTechLevel: true };
    expect(ids(on, 3025)).not.toContain('risclaserpulsemodule');
    expect(ids(on, 2026)).toContain('risclaserpulsemodule');
  });

  it('keeps an order placed before the level counted', () => {
    const before = campaign({ techLevel: 1 });
    const stored = {
      ...before,
      shoppingList: { items: [{ id: 'a', partId: 'snub-nose-ppc' }] },
    };
    const options = { ...before.options, ...variable };
    expect(partOrderRefusal({ ...before, options }, 'snub-nose-ppc')).toMatch(
      /technology level/,
    );
    expect(
      savedOrderRefusal(stored as never, { ...stored, options } as never),
    ).toBeUndefined();
  });
});

it('leaves out Clan parts, but not parts of both sides', () => {
  const options = { allowClanEquipment: false };
  expect(ids()).toContain('clan-er-ppc');
  expect(ids(options)).not.toContain('clan-er-ppc');
  expect(ids(options)).toContain('srm-2');
  expect(partOrderRefusal(campaign(options), 'Clan ER PPC')).toMatch(/Clan/);
});

it('leaves out what nobody makes yet', () => {
  expect(ids()).not.toContain('mml-3');
  expect(ids({}, 3070)).toContain('mml-3');
  expect(ids({ limitByYear: false })).toContain('mml-3');
  // A campaign made on the real date stands before the first BattleMech.
  expect(ids({}, 2026)).toContain('mml-3');
});

it('has no limits where parts are found without a roll', () => {
  const off = { useAcquisitionSystem: false, techLevel: 0 };
  expect(ids(off)).toContain('mml-3');
});

it('never refuses a part the catalog does not know', () => {
  const strict = campaign({ techLevel: 0, allowClanEquipment: false });
  for (const typed of ['standard-armor-pt', 'internal-structure-ct', 'Gizmo'])
    expect(partOrderRefusal(strict, typed)).toBeUndefined();
});

it('lists each name once per side and no infantry gear', () => {
  const parts = orderableParts(campaign({ limitByYear: false }));
  const names = parts.map((part) => `${part.partName}|${part.techSide}`);
  expect(new Set(names).size).toBe(names.length);
  expect(names.join()).not.toMatch(/Infantry Kit|Parka|Chassis Mod|\[BA\]/);
});

it('sells gear and rounds of battle armor and ProtoMechs, not foot soldiers', () => {
  const sold = ids({ limitByYear: false });
  expect(sold).toEqual(
    expect.arrayContaining(['parafoil', 'ammo-stores-0-ba-advanced-srm-1']),
  );
  expect(sold).not.toContain('antimekgear-registry');
});

const ppc = {
  id: 'new',
  partId: 'clan-er-ppc',
  partName: 'ER PPC (Clan)',
  quantity: 1,
  availability: AvailabilityRating.D,
  isConsumable: false,
  status: 'pending' as const,
  attempts: 0,
};

describe('a campaign from before the limits counted', () => {
  // What every such save holds; nobody chose it.
  const old = campaign({
    techLevel: 1,
    allowClanEquipment: false,
    partLimitsCount: undefined,
  });
  // Saved and loaded again.
  const reload = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

  it('orders Advanced, Clan and later parts, on the server too', () => {
    const saved = reload({ ...old, currentDate: '3025-01-01T00:00:00.000Z' });
    for (const id of ['clan-er-ppc', 'angel-ecm', 'mml-3', 'gac-2'])
      expect(partOrderRefusal(saved, id)).toBeUndefined();
    expect(
      savedOrderRefusal(saved, { ...saved, shoppingList: { items: [ppc] } }),
    ).toBeUndefined();
  });

  it('stays at Experimental once that was chosen', () => {
    const chosen = reload({
      ...old,
      options: campaignOptionsWith(old.options, 'techLevel', 3),
    });
    expect(partOrderRefusal(chosen, 'gac-2')).toContain('technology level');
    expect(partOrderRefusal(chosen, 'clan-er-ppc')).toBeUndefined();
  });

  it('keeps what its player picks afterwards', () => {
    const other = campaignOptionsWith(old.options, 'restockParts', true);
    expect(partOrderRefusal({ ...old, options: other }, 'clan-er-ppc')).toBe(
      undefined,
    );
    const picked = reload({
      ...old,
      options: campaignOptionsWith(other, 'allowClanEquipment', false),
    });
    expect(partOrderRefusal(picked, 'clan-er-ppc')).toMatch(/Clan/);
    // Only the picked limit counts.
    expect(partOrderRefusal(picked, 'angel-ecm')).toBeUndefined();
  });
});

it('leaves out Inner Sphere parts, but not parts of both sides', () => {
  const options = { allowInnerSpherePurchases: false };
  expect(ids(options)).not.toContain('medium-laser');
  expect(ids(options)).toContain('clan-er-ppc');
  expect(partOrderRefusal(campaign(options), 'medium-laser')).toMatch(
    /is an Inner Sphere part/,
  );
  expect(
    partOrderRefusal(campaign(options), 'standard-armor-pt'),
  ).toBeUndefined();
  // As in MekHQ, a campaign that finds parts without a roll has no switches.
  expect(ids({ ...options, useAcquisitionSystem: false })).toContain(
    'medium-laser',
  );
});

it('refuses a closed price group, with or without a roll', () => {
  const priceGroups = {
    'energy|innerSphere': { mayBuy: false },
    'armor|shared': { mayBuy: false },
  };
  for (const useAcquisitionSystem of [true, false]) {
    const options = { priceGroups, useAcquisitionSystem };
    expect(ids(options)).not.toContain('medium-laser');
    expect(ids(options)).toContain('clan-er-ppc');
    expect(partOrderRefusal(campaign(options), 'medium-laser')).toMatch(
      /do not allow buying Inner Sphere Energy Weapons/,
    );
    expect(partOrderRefusal(campaign(options), 'standard-armor-pt')).toMatch(
      /do not allow buying common Armor/,
    );
  }
});

it('lets an open group through a closed technology switch', () => {
  const options = {
    allowClanEquipment: false,
    priceGroups: { 'energy|clan': { mayBuy: true } },
  };
  expect(ids(options)).toContain('clan-er-ppc');
});

it('refuses a saved order in a group closed before the save', () => {
  const stored = {
    ...campaign({ priceGroups: { 'armor|shared': { mayBuy: false } } }),
    currentDate: '3025-01-01T00:00:00.000Z',
    shoppingList: { items: [] },
  };
  const order = {
    id: 'req-armor',
    partId: 'standard-armor-pt',
    partName: 'Armor Points',
    quantity: 1,
    availability: AvailabilityRating.D,
    isConsumable: false,
    status: 'pending' as const,
    attempts: 0,
  };
  expect(
    savedOrderRefusal(stored, {
      ...stored,
      shoppingList: { items: [order] },
    }),
  ).toMatch(/do not allow buying common Armor/);
});

it('takes the units found for a stored order, whatever the options say now', () => {
  const stored = {
    ...campaign({ allowClanEquipment: false }),
    currentDate: '3025-01-01T00:00:00.000Z',
    shoppingList: { items: [{ ...ppc, id: 'a' }] },
  };
  const save = (splitFrom: string) =>
    savedOrderRefusal(stored, {
      ...stored,
      shoppingList: {
        items: [{ ...ppc, id: 'b', splitFrom, status: 'in_transit' as const }],
      },
    });
  expect(save('a')).toBeUndefined();
  expect(save('never-ordered')).toMatch(/Clan/);
});
