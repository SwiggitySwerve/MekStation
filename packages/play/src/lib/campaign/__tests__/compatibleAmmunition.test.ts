/**
 * The `compatibleAmmunition` option: which stored rounds load a bin
 * (MekHQ ForceQuartermaster.java removeAmmo, convertShots).
 */
import type { ICampaign } from '@/types/campaign/Campaign';
import type { IPartsInventory } from '@/types/campaign/PartsInventory';
import type { IRepairTicket } from '@/types/campaign/RepairTicket';
import type { IUnitCombatState } from '@/types/campaign/UnitCombatState';

import { createDefaultCampaignOptions } from '@/types/campaign/Campaign';
import { Money } from '@/types/campaign/Money';

import { partIdFor } from '../partIdentity';
import {
  consumeRequiredParts,
  countParts,
  hasRequiredParts,
} from '../partsInventory';
import { soloWorkshopOrders } from '../recovery/soloWorkshop';
import { partsNeeded, ticketsFilledFromStores } from '../repair/partsNeeded';

const bin = (location: string, ammo: string): string =>
  partIdFor(`ammo-${location}-0-${ammo}`);
const need = (partId: string, quantity: number) => [
  { partId, quantity, matched: false },
];
const stores = (...lots: (readonly [string, number])[]): IPartsInventory =>
  lots.map(([partId, quantity], index) => ({
    inventoryId: `lot-${index}`,
    partId,
    partName: partId,
    quantity,
    source: 'acquisition',
    acquiredAt: '3050-01-01T00:00:00.000Z',
  }));
const reload = (
  ticketId: string,
  partId: string,
  quantity: number,
): IRepairTicket => ({
  ticketId,
  unitId: 'unit',
  kind: 'ammo',
  expectedHours: 0.5,
  partsRequired: need(partId, quantity),
  source: 'combat',
  matchId: null,
  createdAt: ticketId,
  status: 'queued',
});
const held = (inventory: IPartsInventory) =>
  Object.fromEntries(countParts(inventory));

const lrm5 = bin('lt', 'ammo-lrm-5');
const lrm20 = bin('rt', 'ammo-lrm-20');

describe('compatibleAmmunition', () => {
  it('leaves other ammunition alone when the option is off', () => {
    const stock = stores([lrm20, 6], [bin('ra', 'ammo-lrm-5'), 24]);
    expect(hasRequiredParts(stock, need(lrm5, 4))).toBe(false);
    expect(consumeRequiredParts(stock, need(lrm5, 4))).toEqual(stock);
    expect(partsNeeded([reload('a', lrm5, 4)], stock, undefined)).toMatchObject(
      [{ partId: lrm5, quantity: 4 }],
    );
  });

  it('takes the exact stock first, then the same ammunition of another bin', () => {
    const other = bin('ra', 'ammo-lrm-5');
    const stock = stores([other, 24], [lrm5, 3]);
    expect(held(consumeRequiredParts(stock, need(lrm5, 5), true))).toEqual({
      [other]: 22,
    });
  });

  it('converts by rack size and keeps the rounds it does not load', () => {
    // 4 LRM 5 salvos are 1 LRM 20 salvo.
    expect(
      held(consumeRequiredParts(stores([lrm5, 11]), need(lrm20, 2), true)),
    ).toEqual({ [lrm5]: 3 });
    // 1 LRM 20 salvo loads 1 LRM 5 salvo and leaves 3 as LRM 5.
    expect(
      held(consumeRequiredParts(stores([lrm20, 2]), need(lrm5, 1), true)),
    ).toEqual({ [lrm20]: 1, [lrm5]: 3 });
    // 3 LRM 5 salvos make no LRM 20 salvo.
    expect(hasRequiredParts(stores([lrm5, 3]), need(lrm20, 1), true)).toBe(
      false,
    );
  });

  it.each([
    ['is-ammo-mml-5-lrm-registry', 'ammo-lrm-5', true],
    ['is-ammo-mml-5-srm-registry', 'ammo-srm-6', true],
    ['is-ammo-mml-5-srm-registry', 'ammo-lrm-5', false],
    ['clan-ammo-atm-6-he', 'clan-ammo-iatm-9-he', true],
    ['clan-ammo-lrm-10-registry', 'ammo-lrm-5', true],
    ['machine-gun-ammo-half', 'ammo-mg-full', true],
    ['light-machine-gun-ammo-full', 'ammo-mg-full', false],
    ['clan-ammo-atm-6-er', 'clan-ammo-atm-6-he', false],
    ['ammo-srm-2-inferno', 'clan-ammo-srm-6-inferno', true],
    ['ammo-srm-6-inferno', 'ammo-srm-6', false],
    ['ammo-lrm-5-swarm', 'ammo-lrm-5-thunder', false],
    ['is-ammo-lrm-5-artemis-capable-registry', 'ammo-lrm-5', false],
    ['is-streak-srm-4-ammo-registry', 'ammo-srm-4', false],
    ['ammo-srm-4', 'ammo-lrm-5', false],
    ['ac-5-ammo', 'ac-10-ammo', false],
  ])('%s loads a %s bin: %s', (stored, wanted, loads) => {
    expect(
      hasRequiredParts(
        stores([bin('lt', stored), 100]),
        need(bin('rt', wanted), 1),
        true,
      ),
    ).toBe(loads);
  });

  it('does not load two bins with the same rounds', () => {
    const queue = [
      reload('a', lrm20, 1),
      reload('b', bin('la', 'ammo-lrm-20'), 1),
    ];
    const stock = stores([lrm5, 4]);
    expect([...ticketsFilledFromStores(queue, stock, true)]).toEqual(['a']);
    expect(partsNeeded(queue, stock, undefined, [], true)).toMatchObject([
      { quantity: 1 },
    ]);
  });

  it('gives every bin its own stock before another bin borrows it', () => {
    const queue = [reload('a', lrm20, 1), reload('b', lrm5, 4)];
    expect(partsNeeded(queue, stores([lrm5, 4]), undefined, [], true)).toEqual([
      expect.objectContaining({ partId: lrm20, quantity: 1 }),
    ]);
  });

  it('asks for nothing the option covers, but still for a stock level', () => {
    const stock = stores([lrm5, 8]);
    expect(
      partsNeeded([reload('a', lrm20, 2)], stock, undefined, [], true),
    ).toEqual([]);
    const level = {
      partId: lrm20,
      partName: 'Ammo',
      quantity: 6,
      isConsumable: true,
    };
    expect(partsNeeded([], stock, undefined, [level], true)).toMatchObject([
      { quantity: 6 },
    ]);
  });

  it('reloads a bin in the workshop from compatible stores and buys nothing', () => {
    const max = {
      unitId: 'unit',
      maxArmorPerLocation: {},
      maxStructurePerLocation: {},
      maxAmmoPerBin: { 'rt-0-ammo-lrm-20': 6 },
    };
    const state: IUnitCombatState = {
      unitId: 'unit',
      currentArmorPerLocation: {},
      currentStructurePerLocation: {},
      destroyedLocations: [],
      destroyedComponents: [],
      heatEnd: 0,
      ammoRemaining: { 'rt-0-ammo-lrm-20': 0 },
      combatReady: true,
      lastCombatOutcomeId: null,
      lastUpdated: null,
    };
    const orders = (compatibleAmmunition: boolean | undefined) =>
      soloWorkshopOrders(
        {
          currentDate: new Date('3050-01-01T00:00:00.000Z'),
          options: {
            ...createDefaultCampaignOptions(),
            compatibleAmmunition,
          },
          finances: { transactions: [], balance: new Money(0) },
          unitCombatStates: { unit: state },
          unitMaxStates: { unit: max },
          repairQueue: [reload('a', lrm20, 6)].map((ticket) => ({
            ...ticket,
            ammoBinId: 'rt-0-ammo-lrm-20',
            pointsToRestore: 6,
          })),
          partsInventory: stores([lrm5, 25]),
        } as unknown as ICampaign,
        [
          {
            unitId: 'unit',
            unitName: 'Archer',
            chassisVariant: 'ARC-2R',
            readiness: 'Damaged',
          },
        ],
        new Map([['unit', { techBase: 'INNER_SPHERE' }]]),
      )[0];

    const on = orders(true);
    expect(on?.blocked).toBeUndefined();
    expect(on?.stock).toEqual([
      { partId: lrm20, available: 6, use: 6, buy: 0, cost: 0 },
    ]);
    expect(held(on?.workshop?.partsInventory ?? [])).toEqual({ [lrm5]: 1 });
    expect(orders(undefined)?.stock).toMatchObject([{ use: 0, buy: 6 }]);
  });
});
