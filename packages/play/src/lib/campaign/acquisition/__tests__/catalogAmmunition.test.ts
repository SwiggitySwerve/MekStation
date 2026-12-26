/** Catalog ammunition ordered into stores, and the bins that draw on it. */
import type { ICampaign } from '@/types/campaign/Campaign';
import type { IPartsInventoryItem } from '@/types/campaign/PartsInventory';

import { createDefaultCampaignOptions } from '@/types/campaign/Campaign';
import { CampaignType } from '@/types/campaign/CampaignType';

import { partIdFor } from '../../partIdentity';
import {
  consumeRequiredParts,
  countParts,
  hasRequiredParts,
} from '../../partsInventory';
import { orderedPartPrice } from '../../repair/supplyPrice';
import { orderableParts, partOrderRefusal } from '../orderableParts';
import { isOutOfUse, partAvailability } from '../partTechnology';

const campaign = (options: object = {}) =>
  ({
    campaignType: CampaignType.MERCENARY,
    currentDate: new Date('3025-01-01T00:00:00.000Z'),
    options: {
      ...createDefaultCampaignOptions(),
      useAcquisitionSystem: true,
      ...options,
    },
  }) as unknown as ICampaign;

const LOOSE = 'ammo-stores-0-ammo-lrm-20';

const stores = (partId: string, quantity: number) =>
  [{ inventoryId: partId, partId, quantity }] as IPartsInventoryItem[];

const need = (partId: string, quantity: number) => [
  { partId, quantity, matched: false },
];

it('lists catalog ammunition as rounds no bin owns yet', () => {
  // MRM launchers are built from 3052.
  const listed = orderableParts({
    ...campaign(),
    currentDate: new Date('3060-01-01T00:00:00.000Z'),
  });
  expect(listed.find(({ partId }) => partId === LOOSE)).toMatchObject({
    partName: 'LRM 20 Ammo',
    isAmmunition: true,
  });
  expect(partIdFor(LOOSE)).toBe(LOOSE);
  const ids = listed.map(({ partId }) => partId);
  // A weapon and its ammunition share the id, and both are listed apart.
  expect(ids).toContain('mrm-20');
  expect(ids).toContain('ammo-stores-0-mrm-20');
  // No bin carries a family entry or a capability label.
  expect(ids).not.toContain('ammo-stores-0-lrm-ammo');
  expect(ids.filter((id) => /-capable/.test(id))).toEqual([]);
});

it('sells the special rounds of guns and mortars', () => {
  const late = {
    ...campaign({ useAcquisitionSystem: false }),
    currentDate: new Date('3150-01-01T00:00:00.000Z'),
  };
  const ids = orderableParts(late).map(({ partId }) => partId);
  expect(ids).toContain('ammo-stores-0-thumperammo');
  for (const round of ['is-ammo-sg-mortar-4', 'is-ammo-sc-mortar-4-registry']) {
    expect(ids).toContain(`ammo-stores-0-${round}`);
    expect(partOrderRefusal(late, `ammo-stores-0-${round}`)).toBeUndefined();
  }
});

it('prices a round as the bin order does', () => {
  const { options } = campaign();
  expect(orderedPartPrice(options, LOOSE, 6)).toBe(
    orderedPartPrice(options, 'ammo-lt-1-ammo-lrm-20', 6),
  );
});

// MegaMek 48fcb2f64 BombType.java:486-619.
it.each([
  ['bomb-he', 'HE Bomb', 5000, 'C'],
  ['bomb-cluster', 'Cluster Bomb', 8000, 'D'],
  ['bomb-inferno', 'Inferno Bomb', 6000, 'D'],
  ['bomb-fuel-air-small', 'Small Fuel-Air Bomb', 18_000, 'C'],
  ['bomb-fuel-air-large', 'Large Fuel-Air Bomb', 35_000, 'F'],
])('sells %s by the piece', (id, partName, price, availability) => {
  const partId = `ammo-stores-0-${id}`;
  expect(partIdFor(partId)).toBe(partId);
  expect(
    orderableParts(campaign()).find((part) => part.partId === partId),
  ).toMatchObject({
    partName,
    isAmmunition: true,
    techSide: 'Inner Sphere and Clan',
  });
  expect(orderedPartPrice(campaign().options, partId, 3)).toBe(3 * price);
  expect(partAvailability(campaign(), partId, 3025)).toBe(availability);
});

// BombType.java:621-650,732-764,798-826: lost in the Succession Wars, then built again.
it.each([
  ['bomb-laser-guided', 3034, 'X', 3035, 'F', 10_000],
  ['bomb-thunder', 3049, 'F', 3052, 'D', 12_000],
  ['tag-pod', 3034, 'X', 3035, 'F', 50_000],
])(
  '%s is harder to find while it is lost',
  (id, lost, rare, back, code, price) => {
    const partId = `ammo-stores-0-${id}`;
    expect(isOutOfUse(campaign(), partId, lost)).toBe(true);
    expect(partAvailability(campaign(), partId, lost)).toBe(rare);
    expect(isOutOfUse(campaign(), partId, back)).toBe(false);
    expect(partAvailability(campaign(), partId, back)).toBe(code);
    expect(orderedPartPrice(campaign().options, partId, 2)).toBe(2 * price);
  },
);

// BombType.java:330-358,653-704.
it.each([
  ['rocket-pod', 'Inner Sphere', 3055, 'B', 15_000],
  ['air-to-air-arrow', 'Inner Sphere and Clan', 3064, 'F', 9000],
  ['light-air-to-air', 'Inner Sphere', 3064, 'F', 6000],
])('sells %s once it is built', (id, techSide, year, code, price) => {
  const partId = `ammo-stores-0-${id}`;
  const listed = (at: number) =>
    orderableParts({
      ...campaign(),
      currentDate: new Date(`${at}-01-01T00:00:00.000Z`),
    }).find((part) => part.partId === partId);
  expect(listed(year - 1)).toBeUndefined();
  expect(listed(3075)).toMatchObject({ techSide });
  expect(partAvailability(campaign(), partId, 3025)).toBe('X');
  expect(partAvailability(campaign(), partId, 3075)).toBe(code);
  expect(orderedPartPrice(campaign().options, partId, 2)).toBe(2 * price);
});

it('holds Clan ammunition to the campaign limits and its availability', () => {
  const clan = 'ammo-stores-0-clan-ammo-lrm-20-registry';
  expect(partOrderRefusal(campaign(), clan)).toBeUndefined();
  expect(
    partOrderRefusal(campaign({ allowClanEquipment: false }), clan),
  ).toMatch(/Clan/);
  expect(partAvailability(campaign(), clan, 3025)).toBe('X');
  expect(partAvailability(campaign(), LOOSE, 3025)).toBeDefined();
});

it("loads a bin from its own rounds first, then from stores' rounds", () => {
  const inventory = [
    ...stores('ammo-lt-1-ammo-lrm-20', 2),
    ...stores(LOOSE, 10),
  ];
  const bin = need('ammo-lt-1-ammo-lrm-20', 6);
  expect(hasRequiredParts(inventory, bin)).toBe(true);
  expect(Array.from(countParts(consumeRequiredParts(inventory, bin)))).toEqual([
    [LOOSE, 6],
  ]);
  // The second bin of a paired slot takes the same ammunition.
  expect(hasRequiredParts(inventory, need('ammo-lt-1-ammo-lrm-20-2', 6))).toBe(
    true,
  );
});

it('takes no weapon in stores for rounds', () => {
  expect(
    hasRequiredParts(stores('mrm-20', 5), need('ammo-lt-1-mrm-20', 1)),
  ).toBe(false);
  expect(
    hasRequiredParts(stores(LOOSE, 5), need('ammo-lt-1-ammo-lrm-5', 1)),
  ).toBe(false);
});
