/**
 * The item PUT works out a refit again from the two designs the server keeps.
 * Each row alters what an honest page would send, through the real route.
 */
import type { NextApiRequest, NextApiResponse } from 'next';

import { createMocks, type Body } from 'node-mocks-http';

import type { ICampaign } from '@/types/campaign/Campaign';
import type { IRefitOrder } from '@/types/campaign/Refit';
import type { UnitState } from '@/unit-editor/unitState';

import { changeBays } from '@/lib/campaign/facilities/repairBays';
import { buildPopulatedCampaign } from '@/lib/campaign/persistence/__tests__/campaignFixture';
import { buildSerializedCampaign } from '@/lib/campaign/persistence/campaignEnvelope';
import { refitDifficulty, refitTarget } from '@/lib/campaign/refit/refitCheck';
import { refitCostsQuality } from '@/lib/campaign/refit/refitClass';
import { refitPartsCost } from '@/lib/campaign/refit/refitParts';
import { createRefitOrder } from '@/lib/campaign/refit/refitPipeline';
import { designFile } from '@/lib/campaign/refit/refitTakenOff';
import { refitWork } from '@/lib/campaign/refit/refitWork';
import { payForOrder, refundOrder } from '@/lib/campaign/repair/orderPayment';
import { refitPrice } from '@/lib/campaign/repair/supplyPrice';
import idHandler from '@/pages/api/campaigns/[id]';
import { saveCampaign } from '@/services/campaignPersistence/CampaignPersistenceService';
import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { getEquipmentRegistry } from '@/services/equipment/EquipmentRegistry';
import {
  unitLoaderService,
  type IRawSerializedUnit,
} from '@/services/units/unitLoaderService';
import { parseUnit } from '@/services/units/unitLoaderService/unitContractAdapter';
import {
  getUnitRepository,
  resetUnitRepository,
} from '@/services/units/UnitRepository';
import { resetVersionRepository } from '@/services/units/VersionRepository';
import { TransactionType } from '@/types/campaign/enums/TransactionType';
import { Money } from '@/types/campaign/Money';
import { GyroType } from '@/types/construction/GyroType';

import locust from '../../../../../../public/data/units/battlemechs/1-age-of-war/standard/Locust LCT-1V.json';
import { useTempCampaignDatabase } from './campaignJournalEffectsFixture';

const ID = 'put-refit';
const LOCUST = {
  unitId: 'unit-a',
  unitRef: 'locust-lct-1v',
  unitSource: 'canonical',
  unitName: 'Locust LCT-1V',
  chassisVariant: 'LCT-1V',
  readiness: 'Ready',
} as const;

useTempCampaignDatabase('put-refit-');
afterEach(() => {
  resetUnitRepository();
  resetVersionRepository();
});

let before: UnitState;
let after: UnitState;
beforeAll(async () => {
  expect(await getEquipmentRegistry().initialize()).toBe('ready');
  await getEquipmentLookupService().initialize();
  before = unitLoaderService.mapToUnitState(
    parseUnit(locust, locust.id) as unknown as IRawSerializedUnit,
    true,
  );
  after = {
    ...before,
    gyroType: GyroType.HEAVY_DUTY,
    equipment: before.equipment.filter(
      ({ equipmentId }) => equipmentId !== 'medium-laser',
    ),
    isModified: true,
  };
});

const base = (): ICampaign => {
  const campaign = buildPopulatedCampaign();
  const root = campaign.forces.get(campaign.rootForceId)!;
  return {
    ...campaign,
    id: ID,
    options: { ...campaign.options, payForRepairs: true },
    forces: new Map([[root.id, { ...root, unitIds: ['unit-a'] }]]),
    finances: { ...campaign.finances, balance: new Money(5_000_000) },
    refitOrders: [],
  };
};

const envelopeOf = (campaign: ICampaign, unit: object) =>
  buildSerializedCampaign(campaign, 'device', 1, {
    campaignId: ID,
    pilots: [],
    units: [unit],
    missions: [],
  } as never);

async function put(
  campaign: ICampaign,
  baseVersion: number,
  unit: object = LOCUST,
): Promise<string | number> {
  const { req, res } = createMocks<NextApiRequest, NextApiResponse>({
    method: 'PUT',
    query: { id: ID },
    body: {
      envelope: envelopeOf(campaign, unit),
      baseVersion,
    } as unknown as Body,
  });
  await idHandler(req, res);
  const { code, error } = res._getJSONData() as Record<string, string>;
  return code ? `${code}: ${error}` : res._getStatusCode();
}

/** What the page saves for this refit, and its price. */
function honestOrder({ options, currentDate }: ICampaign) {
  const created = getUnitRepository().create({
    chassis: 'Locust',
    variant: `LCT-1V ${Math.random()}`,
    data: JSON.parse(JSON.stringify(designFile(after))),
  });
  if (!created.success || !created.data) throw new Error('design not saved');
  const work = refitWork(before, after);
  const refitClass = work.refitClass!;
  const estimatedCost = refitPartsCost(options, work);
  const price = refitPrice(options, estimatedCost, 1);
  const order: IRefitOrder = {
    ...createRefitOrder({
      id: 'refit-1',
      unitId: 'unit-a',
      targetConfiguration: {} as IRefitOrder['targetConfiguration'],
      refitClass,
      estimatedCost,
      estimatedHours: work.hours,
      createdAt: currentDate.toISOString(),
    }),
    status: 'in-progress',
    price,
    toStores: work.toStores,
    difficulty: refitDifficulty(refitClass),
    ...(refitCostsQuality(refitClass) && { costsQuality: true as const }),
    targetDesign: {
      unitRef: created.data.id,
      sourceVersion: 1,
      chassis: 'Locust',
      variant: 'LCT-1V',
      limits: {
        unitId: 'unit-a',
        maxArmorPerLocation: {},
        maxStructurePerLocation: {},
        maxAmmoPerBin: {},
      },
    },
  };
  return { order, price };
}

const placed = (
  campaign: ICampaign,
  order: IRefitOrder,
  price: number,
): ICampaign => ({
  ...campaign,
  refitOrders: [order],
  finances: payForOrder(campaign, {
    orderId: order.id,
    price,
    type: TransactionType.Repair,
    description: 'Refit',
  }),
});

it('takes a refit as the page works it out and refuses one that claims better', async () => {
  const start = base();
  expect(await put(start, 0)).toBe(200);
  const { order, price } = honestOrder(start);
  expect(price).toBeGreaterThan(0);
  expect(order.costsQuality).toBe(true);
  expect(order.toStores!.map(({ system }) => system)).toEqual(
    expect.arrayContaining(['gyro', 'item']),
  );
  const altered = (change: Partial<IRefitOrder>) =>
    placed(start, { ...order, ...change }, price);
  const spare = { partId: 'gauss-rifle', partName: 'Gauss Rifle', quantity: 1 };

  const less = /^MONEY_MISMATCH: The refit of Locust LCT-1V claims less work/;
  const work = [
    { estimatedHours: order.estimatedHours - 1 },
    { difficulty: undefined },
    { costsQuality: undefined },
    { toStores: [...order.toStores!, spare] },
    { estimatedHours: 0, status: 'completed' as const },
  ];
  for (const change of work)
    expect([change, await put(altered(change), 1)]).toEqual([
      change,
      expect.stringMatching(less),
    ]);
  const unpaid = /^MONEY_MISMATCH: .* was not paid for in full/;
  expect(await put(placed(start, order, price - 1), 1)).toMatch(unpaid);
  expect(await put({ ...start, refitOrders: [order] }, 1)).toMatch(unpaid);

  const honest = placed(start, order, price);
  expect(await put(honest, 1)).toBe(200);

  // Known now: it may go on, and its facts stay.
  const later = (change: Partial<IRefitOrder>): ICampaign => ({
    ...honest,
    refitOrders: [{ ...order, hoursCompleted: 8, ...change }],
  });
  expect(await put(later({ estimatedHours: 8 }), 2)).toMatch(
    /changed after it was ordered/,
  );
  expect(await put(later({ toStores: [spare] }), 2)).toMatch(
    /changed after it was ordered/,
  );
  expect(await put(later({}), 2)).toBe(200);
});

it('takes a refit whose unit stands in a rented bay', async () => {
  const campaign = base();
  const start: ICampaign = {
    ...campaign,
    missions: new Map(),
    options: { ...campaign.options, rentedRepairBayPrice: 100 },
  };
  await put(start, 0);
  const { order, price } = honestOrder(start);
  const rented = changeBays(start, { 'unit-a': 'factory' });
  if (typeof rented === 'string') throw new Error(rented);
  const housed = { ...start, ...rented };
  expect(refitTarget(housed, undefined, 'unit-a', 3)).toBe(
    refitTarget(start, undefined, 'unit-a', 3) - 4,
  );
  expect(await put(housed, 1)).toBe(200);
  expect(await put(placed(housed, order, price), 2)).toBe(200);
});

it('takes a refit cancelled before the save, and not one reopened after its refund', async () => {
  const start = base();
  await put(start, 0);
  const { order, price } = honestOrder(start);
  const paid = placed(start, order, price);
  const cancelled: ICampaign = {
    ...paid,
    refitOrders: [{ ...order, status: 'cancelled' }],
    finances: refundOrder(paid, {
      orderId: order.id,
      price,
      description: 'Cancelled',
    }),
  };
  expect(await put(cancelled, 1)).toBe(200);
  expect(await put({ ...cancelled, refitOrders: [order] }, 2)).toMatch(
    /not paid for in full/,
  );
});

it('counts parts out of stores as paid', async () => {
  const start = base();
  await put(start, 0);
  const { order } = honestOrder(start);
  const storedParts = refitWork(before, after).parts.map(
    ({ stock }, index) => ({
      inventoryId: `lot-${index}`,
      partId: stock!.partId,
      partName: stock!.name,
      quantity: stock!.quantity,
      source: 'acquisition' as const,
      acquiredAt: '3025-01-01T00:00:00.000Z',
    }),
  );
  const { price: _paid, ...free } = order;
  expect(
    await put({ ...start, refitOrders: [{ ...free, storedParts }] }, 1),
  ).toBe(200);
});

it('leaves the refits of older saves alone', async () => {
  // Ordered before hours, difficulty and spares followed MekHQ.
  const start = base();
  const { order } = honestOrder(start);
  const {
    price: _price,
    toStores: _toStores,
    costsQuality: _quality,
    difficulty: _difficulty,
    ...old
  } = { ...order, estimatedHours: 1, id: 'refit-old' };
  const saved = { ...start, refitOrders: [old] };
  expect(await put(saved, 0)).toBe(200);
  expect(
    await put({ ...saved, refitOrders: [{ ...old, hoursCompleted: 1 }] }, 1),
  ).toBe(200);
});

it('has nothing to compare for a unit an older save never linked to a design', async () => {
  const { unitRef: _ref, unitSource: _source, ...unlinked } = LOCUST;
  const start = base();
  // Stored directly: a new campaign may no longer hold such a unit.
  const { kind } = saveCampaign(envelopeOf(start, unlinked), 0);
  expect(kind).toBe('ok');
  const { order } = honestOrder(start);
  expect(await put({ ...start, refitOrders: [order] }, 1, unlinked)).toBe(200);
});
