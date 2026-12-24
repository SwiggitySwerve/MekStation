/**
 * Solo workshop orders quote real repair tickets: full service, single jobs,
 * stock use and flat supply purchases, completed by the repair processor.
 */
import type { ICampaign } from '@/types/campaign/Campaign';
import type { IPartsInventoryItem } from '@/types/campaign/PartsInventory';
import type { IRepairTicket } from '@/types/campaign/RepairTicket';
import type { IRosterUnitProjection } from '@/types/campaign/RosterUnitProjection';
import type {
  IUnitCombatState,
  IUnitMaxState,
} from '@/types/campaign/UnitCombatState';

import { buildTicketsFromUnitState } from '@/lib/campaign/repair/repairQueueBuilder';
import { createDefaultCampaignOptions } from '@/types/campaign/Campaign';
import { CampaignType } from '@/types/campaign/CampaignType';
import { Money } from '@/types/campaign/Money';

import { SUPPLY_RATES } from '../../repair/supplyPrice';
import { soloWorkshopOrders } from '../soloWorkshop';

const DATE = new Date('3025-03-01T00:00:00.000Z');

const atlasMax: IUnitMaxState = {
  unitId: 'atlas',
  maxArmorPerLocation: { LA: 20, CT: 30 },
  maxStructurePerLocation: { LA: 10, CT: 20 },
  maxAmmoPerBin: { 'ac20-1': 10 },
};
const bravoMax: IUnitMaxState = {
  unitId: 'bravo',
  maxArmorPerLocation: { RA: 16 },
  maxStructurePerLocation: { RA: 8 },
  maxAmmoPerBin: {},
};

function intact(max: IUnitMaxState): IUnitCombatState {
  return {
    unitId: max.unitId,
    currentArmorPerLocation: { ...max.maxArmorPerLocation },
    currentStructurePerLocation: { ...max.maxStructurePerLocation },
    destroyedLocations: [],
    destroyedComponents: [],
    heatEnd: 0,
    ammoRemaining: { ...max.maxAmmoPerBin },
    combatReady: true,
    lastCombatOutcomeId: null,
    lastUpdated: null,
  };
}

/** Atlas: LA armor -12, one Medium Laser in LA, AC/20 bin empty. */
const atlasDamaged: IUnitCombatState = {
  ...intact(atlasMax),
  currentArmorPerLocation: { LA: 8, CT: 30 },
  destroyedComponents: [
    {
      location: 'LA',
      slot: 2,
      componentType: 'weapon',
      name: 'Medium Laser',
      destroyedAt: 'm1',
    },
  ],
  ammoRemaining: { 'ac20-1': 0 },
};
const bravoDamaged: IUnitCombatState = {
  ...intact(bravoMax),
  currentArmorPerLocation: { RA: 10 },
};

const roster: readonly IRosterUnitProjection[] = [
  {
    unitId: 'atlas',
    unitName: 'Atlas',
    chassisVariant: 'AS7-D',
    readiness: 'Damaged',
  },
  {
    unitId: 'bravo',
    unitName: 'Wolverine',
    chassisVariant: 'WVR-6R',
    readiness: 'Damaged',
  },
];

function tickets(
  state: IUnitCombatState,
  max: IUnitMaxState,
  matchId = 'm1',
): IRepairTicket[] {
  return buildTicketsFromUnitState({
    state,
    maxState: max,
    matchId,
    createdAt: '3025-02-28T00:00:00.000Z',
  });
}

function campaign(overrides: Partial<ICampaign> = {}): ICampaign {
  const states = { atlas: atlasDamaged, bravo: bravoDamaged };
  return {
    id: 'camp-1',
    name: 'Workshop',
    currentDate: DATE,
    factionId: 'mercenary',
    forces: new Map(),
    rootForceId: 'force-root',
    missions: new Map(),
    finances: { transactions: [], balance: new Money(0) },
    factionStandings: {},
    options: createDefaultCampaignOptions(),
    campaignType: CampaignType.MERCENARY,
    createdAt: DATE.toISOString(),
    updatedAt: DATE.toISOString(),
    unitCombatStates: states,
    unitMaxStates: { atlas: atlasMax, bravo: bravoMax },
    repairQueue: [
      ...tickets(atlasDamaged, atlasMax),
      ...tickets(bravoDamaged, bravoMax),
    ],
    partsInventory: [],
    ...overrides,
  } as ICampaign;
}

function lot(
  partId: string,
  quantity: number,
  inventoryId = `lot-${partId}`,
): IPartsInventoryItem {
  return {
    inventoryId,
    partId,
    partName: partId,
    quantity,
    source: 'salvage',
    acquiredAt: DATE.toISOString(),
  };
}

const assigned = new Map(
  roster.map((row) => [row.unitId, { techBase: 'INNER_SPHERE' }]),
);
const atlasOrders = (c: ICampaign) =>
  soloWorkshopOrders(c, roster, assigned).filter((o) => o.unitId === 'atlas');

describe('soloWorkshopOrders', () => {
  it('will not spend on a stale slot with the same name at the same location', () => {
    const current = {
      ...atlasDamaged,
      destroyedComponents: [
        { ...atlasDamaged.destroyedComponents[0], slot: 5 },
      ],
    };
    const original = tickets(atlasDamaged, atlasMax);
    const orders = atlasOrders(
      campaign({
        unitCombatStates: { atlas: current, bravo: bravoDamaged },
        repairQueue: original,
      }),
    );
    for (const q of [
      orders[0],
      orders.find((o) => o.title.includes('Laser'))!,
    ]) {
      expect(q.blocked).toMatch(/component|slot/i);
      expect(q.workshop).toBeUndefined();
      expect(q.cost).toBe(0);
    }
    expect(orders.find((o) => o.kind === 'reload')?.blocked).toBeUndefined();
  });

  it.each([
    ['zero work', { pointsToRestore: 0 }],
    ['missing points', { pointsToRestore: undefined }],
    ['more parts than points', { pointsToRestore: 1 }],
    ['missing parts', { partsRequired: [] }],
    [
      'wrong part',
      {
        partsRequired: [
          { partId: 'Medium Laser', quantity: 12, matched: false },
        ],
      },
    ],
    ['negative hours', { remainingHours: -1 }],
    ['zero hours on an open ticket', { remainingHours: 0 }],
    ['corrupt hours', { expectedHours: Number.NaN }],
  ] as const)(
    'refuses %s without buying anything or closing a ticket',
    (_, patch) => {
      const [armor] = tickets(atlasDamaged, atlasMax);
      const [order] = atlasOrders(
        campaign({ repairQueue: [{ ...armor, ...patch }] }),
      );
      expect(order.blocked).toBeTruthy();
      expect(order.workshop).toBeUndefined();
      expect(order.cost).toBe(0);
    },
  );

  it('does not overwrite an unrelated ticket with the same id', () => {
    const [a] = tickets(atlasDamaged, atlasMax);
    const [b] = tickets(bravoDamaged, bravoMax);
    const orders = soloWorkshopOrders(
      campaign({ repairQueue: [a, { ...b, ticketId: a.ticketId }] }),
      roster,
      assigned,
    );
    expect(orders).toHaveLength(2);
    for (const order of orders) {
      expect(order.blocked).toBeTruthy();
      expect(order.workshop).toBeUndefined();
    }
  });

  it('offers a full service plus one order per repair job, priced from flat Solo supply rates', () => {
    const orders = atlasOrders(campaign());
    expect(orders.map((o) => [o.kind, o.title])).toEqual([
      ['service', 'Full service · Atlas'],
      ['repair', 'Armor LA · Atlas'],
      ['repair', 'Medium Laser LA · Atlas'],
      ['reload', 'Reload ac20-1 · Atlas'],
    ]);
    const service = orders[0];
    // The catalog prices the Medium Laser; 'ac20-1' names no catalog bin.
    expect(service.cost).toBe(12 * 625 + 40_000 + 10 * 100);
    expect(service.days).toBe(1);
    expect(service.details).toEqual(
      expect.arrayContaining([
        'Restore 12 armor points on LA',
        'Replace Medium Laser (LA)',
        'Load 10 rounds into ac20-1',
        '5.7 tech-hours',
      ]),
    );
    expect(service.stock).toEqual([
      {
        partId: 'standard-armor-pt',
        available: 0,
        use: 0,
        buy: 12,
        cost: 7500,
      },
      { partId: 'Medium Laser', available: 0, use: 0, buy: 1, cost: 40_000 },
      { partId: 'ammo-ac20-1', available: 0, use: 0, buy: 10, cost: 1000 },
    ]);
    expect(service.workshop!.unitCombatStates.atlas).toMatchObject({
      currentArmorPerLocation: atlasMax.maxArmorPerLocation,
      ammoRemaining: atlasMax.maxAmmoPerBin,
      destroyedComponents: [],
    });
    expect(service.workshop!.partsInventory).toEqual([]);
    expect(
      service
        .workshop!.repairQueue!.filter((t) => t.unitId === 'atlas')
        .map((t) => t.status),
    ).toEqual(['completed', 'completed', 'completed']);
  });

  it('keeps the rates in one Solo owner', () => {
    expect(SUPPLY_RATES).toEqual({
      armor: 625,
      structure: 1250,
      ammo: 100,
      component: 10_000,
    });
  });

  it('uses stock on hand before buying the exact deficit, with no charge for stocked parts', () => {
    const spare = lot('medium-laser-unrelated', 3);
    const c = campaign({
      partsInventory: [
        lot('standard-armor-pt', 5),
        spare,
        lot('Medium Laser', 1),
      ],
    });
    const armor = atlasOrders(c).find((o) => o.title === 'Armor LA · Atlas')!;
    expect(armor.stock).toEqual([
      {
        partId: 'standard-armor-pt',
        available: 5,
        use: 5,
        buy: 7,
        cost: 7 * 625,
      },
    ]);
    expect(armor.cost).toBe(4375);
    expect(armor.workshop!.partsInventory).toEqual([
      spare,
      lot('Medium Laser', 1),
    ]);
    const laser = atlasOrders(c).find(
      (o) => o.title === 'Medium Laser LA · Atlas',
    )!;
    expect(laser.cost).toBe(0);
    expect(laser.stock).toEqual([
      { partId: 'Medium Laser', available: 1, use: 1, buy: 0, cost: 0 },
    ]);
  });

  it('changes only the selected tickets and unit, preserving queue order and other units', () => {
    const c = campaign();
    const before = JSON.stringify([
      c.repairQueue,
      c.unitCombatStates,
      c.partsInventory,
    ]);
    const armor = atlasOrders(c).find((o) => o.title === 'Armor LA · Atlas')!;
    const queue = armor.workshop!.repairQueue!;
    expect(queue.map((t) => t.ticketId)).toEqual(
      c.repairQueue!.map((t) => t.ticketId),
    );
    queue.forEach((ticket, i) => {
      if (ticket.ticketId.includes('-armor-LA'))
        expect(ticket.status).toBe('completed');
      else expect(ticket).toBe(c.repairQueue![i]);
    });
    expect(armor.workshop!.unitCombatStates.bravo).toBe(bravoDamaged);
    expect(armor.workshop!.unitCombatStates.atlas).toMatchObject({
      currentArmorPerLocation: atlasMax.maxArmorPerLocation,
      ammoRemaining: { 'ac20-1': 0 },
      destroyedComponents: atlasDamaged.destroyedComponents,
    });
    expect(
      JSON.stringify([c.repairQueue, c.unitCombatStates, c.partsInventory]),
    ).toBe(before);
  });

  it('offers nothing for write-offs, units off the roster or units without active tickets', () => {
    const writtenOff = { ...atlasDamaged, combatReady: false };
    const terminal = tickets(bravoDamaged, bravoMax).map((t) => ({
      ...t,
      status: 'completed' as const,
    }));
    const c = campaign({
      unitCombatStates: { atlas: writtenOff, bravo: bravoDamaged },
      repairQueue: [...tickets(atlasDamaged, atlasMax), ...terminal],
    });
    expect(soloWorkshopOrders(c, roster, assigned)).toEqual([]);
    expect(soloWorkshopOrders(campaign(), [], assigned)).toEqual([]);
  });

  it('offers the repairs of a recovered wreck, which the roster lists as destroyed', () => {
    const wreck = {
      ...atlasDamaged,
      combatReady: false,
      wreckRecovered: true as const,
    };
    const c = campaign({
      unitCombatStates: { atlas: wreck, bravo: intact(bravoMax) },
      repairQueue: tickets(wreck, atlasMax),
    });
    const destroyed = roster.map((unit) => ({
      ...unit,
      readiness: 'Destroyed' as const,
    }));
    const orders = soloWorkshopOrders(c, destroyed, assigned);
    const jobs = (list: typeof orders) =>
      list.map(({ kind, title, cost, blocked }) => ({
        kind,
        title,
        cost,
        blocked,
      }));
    expect(jobs(orders)).toEqual(jobs(atlasOrders(campaign())));
    const serviced = orders[0].workshop?.unitCombatStates.atlas;
    expect(serviced?.combatReady).toBe(true);
    expect(serviced?.wreckRecovered).toBeUndefined();
  });

  it('combines whole settlement tickets that split one deficit', () => {
    const [m0, m1] = [
      tickets(atlasDamaged, atlasMax, 'm0')[0],
      tickets(atlasDamaged, atlasMax)[0],
    ];
    const part = (n: number) => [
      { partId: 'standard-armor-pt', quantity: n, matched: false },
    ];
    const split = [
      { ...m0, pointsToRestore: 5, expectedHours: 0.5, partsRequired: part(5) },
      { ...m1, pointsToRestore: 7, expectedHours: 0.7, partsRequired: part(7) },
    ];
    const c = campaign({
      unitCombatStates: {
        atlas: {
          ...atlasDamaged,
          destroyedComponents: [],
          ammoRemaining: { 'ac20-1': 10 },
        },
        bravo: intact(bravoMax),
      },
      repairQueue: split,
    });
    const [service, ...rest] = atlasOrders(c);
    expect(rest).toEqual([]);
    expect(service.blocked).toBeUndefined();
    expect(service.stock).toEqual([
      {
        partId: 'standard-armor-pt',
        available: 0,
        use: 0,
        buy: 12,
        cost: 7500,
      },
    ]);
    expect(service.workshop!.repairQueue!.map((t) => t.status)).toEqual([
      'completed',
      'completed',
    ]);
    expect(
      service.workshop!.unitCombatStates.atlas.currentArmorPerLocation,
    ).toEqual(atlasMax.maxArmorPerLocation);
  });

  it('buys one component per ticket for repeated components in a location', () => {
    const twoLasers = {
      ...intact(atlasMax),
      destroyedComponents: [
        {
          location: 'LA',
          slot: 2,
          componentType: 'weapon',
          name: 'Medium Laser',
          destroyedAt: 'm1',
        },
        {
          location: 'LA',
          slot: 3,
          componentType: 'weapon',
          name: 'Medium Laser',
          destroyedAt: 'm1',
        },
      ],
    };
    const c = campaign({
      unitCombatStates: { atlas: twoLasers, bravo: intact(bravoMax) },
      repairQueue: tickets(twoLasers, atlasMax),
    });
    const [service, ...rest] = atlasOrders(c);
    expect(rest).toEqual([]);
    expect(service.stock).toEqual([
      { partId: 'Medium Laser', available: 0, use: 0, buy: 2, cost: 80_000 },
    ]);
    expect(
      service.workshop!.unitCombatStates.atlas.destroyedComponents,
    ).toEqual([]);
  });

  it('blocks work larger than the verified deficit without charging or touching stale tickets', () => {
    const older = tickets(
      { ...atlasDamaged, currentArmorPerLocation: { LA: 15, CT: 30 } },
      atlasMax,
      'm0',
    ).filter((t) => t.kind === 'armor');
    const staleBin = tickets(atlasDamaged, atlasMax, 'm0').find(
      (t) => t.kind === 'ammo',
    )!;
    const c = campaign({
      unitCombatStates: {
        atlas: { ...atlasDamaged, ammoRemaining: { 'ac20-1': 10 } },
        bravo: bravoDamaged,
      },
      repairQueue: [
        ...older,
        staleBin,
        ...tickets(atlasDamaged, atlasMax).filter((t) => t.kind !== 'ammo'),
      ],
    });
    const orders = atlasOrders(c);
    expect(orders.map((o) => [o.title, o.blocked])).toEqual([
      [
        'Full service · Atlas',
        'Armor LA needs 12 points but the tickets cover 17.',
      ],
      [
        'Armor LA · Atlas',
        'Armor LA needs 12 points but the tickets cover 17.',
      ],
      ['Medium Laser LA · Atlas', undefined],
      [
        'Reload ac20-1 · Atlas',
        'No matching damage or ammunition shortage for Reload ac20-1.',
      ],
    ]);
    for (const order of orders.filter((o) => o.blocked)) {
      expect(order).toMatchObject({ cost: 0, days: 0, stock: [] });
      expect(order.workshop).toBeUndefined();
    }
    const laser = orders[2];
    expect(laser.cost).toBe(40_000);
    const queue = laser.workshop!.repairQueue!;
    expect(queue[0]).toBe(older[0]);
    expect(queue[1]).toBe(staleBin);
  });

  it('blocks work it cannot verify against a recorded maximum', () => {
    const noMax = campaign({ unitMaxStates: { bravo: bravoMax } });
    const orders = atlasOrders(noMax);
    expect(orders.length).toBeGreaterThan(0);
    for (const order of orders) {
      expect(order.blocked).toMatch(/^No recorded maximum for /);
      expect(order).toMatchObject({ cost: 0, days: 0, stock: [] });
    }
    const noBin = campaign({
      unitMaxStates: {
        atlas: { ...atlasMax, maxAmmoPerBin: {} },
        bravo: bravoMax,
      },
    });
    expect(atlasOrders(noBin).find((o) => o.kind === 'reload')!.blocked).toBe(
      'No matching damage or ammunition shortage for Reload ac20-1.',
    );
  });

  it('always offers service plus reload for ammo, but no duplicate single repair', () => {
    const ammoOnly = { ...intact(atlasMax), ammoRemaining: { 'ac20-1': 4 } };
    const armorOnly = {
      ...intact(bravoMax),
      currentArmorPerLocation: { RA: 12 },
    };
    const c = campaign({
      unitCombatStates: { atlas: ammoOnly, bravo: armorOnly },
      repairQueue: [
        ...tickets(ammoOnly, atlasMax),
        ...tickets(armorOnly, bravoMax),
      ],
    });
    expect(
      soloWorkshopOrders(c, roster, assigned).map((o) => [o.unitId, o.kind]),
    ).toEqual([
      ['atlas', 'service'],
      ['atlas', 'reload'],
      ['bravo', 'service'],
    ]);
  });

  it.each([
    [14, 1],
    [15, 2],
  ])(
    'charges the correct number of days for %i + 26 armor points and a component',
    (arm, days) => {
      const damaged = {
        ...atlasDamaged,
        currentArmorPerLocation: { LA: 20 - arm, CT: 4 },
        ammoRemaining: atlasMax.maxAmmoPerBin,
      };
      const [service] = atlasOrders(
        campaign({
          unitCombatStates: { atlas: damaged },
          repairQueue: tickets(damaged, atlasMax),
        }),
      );
      expect(service.days).toBe(days);
      expect(service.workshop!.repairQueue!.map((t) => t.status)).toEqual([
        'completed',
        'completed',
        'completed',
      ]);
      expect(
        service.workshop!.unitCombatStates.atlas.currentArmorPerLocation,
      ).toEqual(atlasMax.maxArmorPerLocation);
    },
  );

  it('counts workdays with the repair processor and keeps tickets finished on earlier days', () => {
    const gutted = {
      ...intact(atlasMax),
      currentArmorPerLocation: { LA: 8, CT: 30 },
      currentStructurePerLocation: { LA: 10, CT: 2 },
    };
    const c = campaign({
      unitCombatStates: { atlas: gutted, bravo: intact(bravoMax) },
      repairQueue: tickets(gutted, atlasMax),
    });
    const [service] = atlasOrders(c);
    expect(service.details).toEqual([
      'Restore 12 armor points on LA',
      'Restore 18 structure points on CT',
      '10.2 tech-hours',
    ]);
    expect(service.days).toBe(2);
    expect(service.cost).toBe(12 * 625 + 18 * 1250);
    expect(service.workshop!.repairQueue!.map((t) => t.status)).toEqual([
      'completed',
      'completed',
    ]);
    expect(
      service.workshop!.unitCombatStates.atlas.currentStructurePerLocation.CT,
    ).toBe(20);
    expect(
      service.workshop!.unitCombatStates.atlas.currentArmorPerLocation.LA,
    ).toBe(20);
  });

  it('applies payment options and the acquisition cost multiplier', () => {
    const options = {
      ...createDefaultCampaignOptions(),
      payForRepairs: false,
      acquisitionCostMultiplier: 2,
    };
    const [service] = atlasOrders(campaign({ options }));
    expect(service.cost).toBe(10 * 100 * 2);
    expect(
      service.stock.find((s) => s.partId === 'standard-armor-pt'),
    ).toMatchObject({ buy: 12, cost: 0 });
    const noAmmoPay = {
      ...createDefaultCampaignOptions(),
      payForAmmunition: false,
    };
    expect(atlasOrders(campaign({ options: noAmmoPay }))[0].cost).toBe(
      12 * 625 + 40_000,
    );
  });

  it('charges the Clan and mixed technology prices, multiplied together', () => {
    const damaged: IUnitCombatState = {
      ...atlasDamaged,
      destroyedComponents: ['CLERMediumLaser', 'Medium Laser'].map(
        (name, slot) => ({
          location: 'LA',
          slot,
          componentType: 'weapon',
          name,
          destroyedAt: 'm1',
        }),
      ),
    };
    const c = campaign({
      unitCombatStates: { atlas: damaged },
      repairQueue: tickets(damaged, atlasMax),
    });
    const dear = {
      ...c.options,
      clanPartPriceMultiplier: 2,
      mixedTechPartPriceMultiplier: 1.5,
    };
    const prices = (techBase: string, options: typeof c.options = dear) =>
      soloWorkshopOrders(
        { ...c, options },
        roster,
        new Map([['atlas', { techBase }]]),
      )[0].stock.map(({ partId, cost }) => [partId, cost]);

    expect(prices('INNER_SPHERE')).toEqual([
      ['standard-armor-pt', 7500],
      ['CLERMediumLaser', 160_000],
      ['Medium Laser', 40_000],
      ['ammo-ac20-1', 1000],
    ]);
    expect(prices('CLAN')).toEqual([
      ['standard-armor-pt', 15_000],
      ['CLERMediumLaser', 160_000],
      ['Medium Laser', 40_000],
      ['ammo-ac20-1', 2000],
    ]);
    expect(prices('MIXED')).toEqual([
      ['standard-armor-pt', 11_250],
      ['CLERMediumLaser', 240_000],
      ['Medium Laser', 60_000],
      ['ammo-ac20-1', 1500],
    ]);
    expect(
      prices('MIXED', {
        ...c.options,
        clanPartPriceMultiplier: 3,
      })[1],
    ).toEqual(['CLERMediumLaser', 240_000]);
  });

  it('leaves heat-recovery tickets to the caller', () => {
    const heat: IRepairTicket = {
      ...tickets(bravoDamaged, bravoMax)[0],
      ticketId: 'heat',
      kind: 'heat-recovery',
      expectedHours: 0,
      partsRequired: [],
    };
    const c = campaign({
      unitCombatStates: { atlas: intact(atlasMax), bravo: intact(bravoMax) },
      repairQueue: [heat],
    });
    expect(soloWorkshopOrders(c, roster, assigned)).toEqual([]);
  });
});
