/** One order for all the parts a unit's repairs lack. */
import type { ICampaign } from '@/types/campaign/Campaign';
import type { IRepairTicket } from '@/types/campaign/RepairTicket';

import { unitPartsOrder } from '@/lib/campaign/acquisition/unitPartsOrder';
import { unitNewPrice } from '@/lib/campaign/maxState/unitNewPrice';
import { orderRating } from '@/lib/campaign/repair/orderedKind';
import { createHostCoopSession } from '@/types/campaign/CoopSession';

import { orderUnitParts } from '../unitPartsOrderActions';
import { useCampaignPersistenceStore } from '../useCampaignPersistenceStore';
import { useCampaignRosterStore } from '../useCampaignRosterStore';
import { resetCampaignStore, useCampaignStore } from '../useCampaignStore';

const ticket = (
  unitId: string,
  partId: string,
  createdAt: string,
): IRepairTicket => ({
  ticketId: `${unitId}-${partId}-${createdAt}`,
  unitId,
  kind: 'component',
  componentName: partId,
  expectedHours: 2,
  partsRequired: [{ partId, quantity: 1, matched: false }],
  source: 'combat',
  matchId: null,
  createdAt,
  status: 'parts-needed',
});

const saveCampaign = jest.fn();
const campaign = () => useCampaignStore().getState().campaign as ICampaign;
const wanted = (unitId: string) =>
  unitPartsOrder(campaign(), unitId).parts.map(({ partId, quantity }) => [
    partId,
    quantity,
  ]);

/** Stores hold one medium laser, which the Atlas's first ticket takes. */
function start(startingFunds: number): void {
  useCampaignPersistenceStore.getState().reset();
  resetCampaignStore();
  const store = useCampaignStore().getState();
  store.createCampaign('Orders', 'mercenary', { startingFunds });
  store.updateCampaign({
    repairQueue: [
      ticket('atlas', 'medium-laser', '1'),
      ticket('atlas', 'medium-laser', '2'),
      ticket('atlas', 'ac-20', '3'),
      ticket('locust', 'medium-laser', '4'),
    ],
    partsInventory: [
      {
        inventoryId: 'lot',
        partId: 'medium-laser',
        partName: 'Medium Laser',
        quantity: 1,
        source: 'acquisition',
        acquiredAt: '3025-01-01T00:00:00.000Z',
      },
    ],
  } as Partial<ICampaign>);
  useCampaignRosterStore.setState({ campaignId: campaign().id, pilots: [] });
  saveCampaign.mockReset().mockResolvedValue({ status: 'saved' });
  useCampaignPersistenceStore.setState({ dirty: false, saveCampaign });
}

it.each(['solo', 'host'])(
  'orders what stores and open orders leave a unit short of, in one save (%s)',
  async (mode) => {
    start(10_000_000);
    if (mode === 'host')
      useCampaignStore().setState({
        campaign: {
          ...campaign(),
          coopSession: createHostCoopSession('ROOM', 'match'),
        },
      });
    expect(wanted('atlas')).toEqual([
      ['medium-laser', 1],
      ['ac-20', 1],
    ]);
    const { price } = unitPartsOrder(campaign(), 'atlas');
    const before = campaign().finances.balance.amount;

    expect(await orderUnitParts('atlas')).toEqual({ applied: true });

    expect(price).toBeGreaterThan(0);
    expect(campaign().finances.balance.amount).toBe(before - price);
    expect(campaign().shoppingList?.items).toHaveLength(2);
    expect(saveCampaign).toHaveBeenCalledTimes(1);
    expect(wanted('atlas')).toEqual([]);
    expect(wanted('locust')).toEqual([['medium-laser', 1]]);
    expect((await orderUnitParts('atlas')).applied).toBe(false);
  },
);

it('orders nothing when the money does not cover all of it', async () => {
  start(10_000_000);
  const { price } = unitPartsOrder(campaign(), 'atlas');
  start(price - 1);
  const before = campaign();
  expect(await orderUnitParts('atlas')).toMatchObject({
    applied: false,
    reason: expect.stringMatching(/^This costs /),
  });
  expect(campaign()).toBe(before);
});

it('rates a part by the unit that needs it, as the order page does', async () => {
  start(10_000_000);
  const ARMOR = 'standard-armor-pt';
  useCampaignStore()
    .getState()
    .updateCampaign({
      currentDate: new Date('3055-01-01T00:00:00.000Z'),
      repairQueue: [ticket('atlas', ARMOR, '1')],
      unitMaxStates: {
        atlas: {
          unitId: 'atlas',
          newPrice: unitNewPrice({
            unitType: 'BattleMech',
            techBase: 'INNER_SPHERE',
            tonnage: 50,
            engine: { type: 'FUSION', rating: 200 },
            gyro: { type: 'STANDARD' },
            cockpit: 'STANDARD',
            structure: { type: 'STANDARD' },
            armor: { type: 'STEALTH', allocation: {} },
            movement: { walk: 4, jump: 0 },
            equipment: [],
            criticalSlots: {},
          }),
          maxArmorPerLocation: {},
          maxStructurePerLocation: {},
          maxAmmoPerBin: {},
        },
      },
    } as Partial<ICampaign>);
  const rating = orderRating(campaign(), ARMOR);
  expect(rating).toEqual({
    availability: 'E',
    ratedAs: 'stealth-armor-points',
  });
  expect(await orderUnitParts('atlas')).toEqual({ applied: true });
  expect(campaign().shoppingList?.items).toMatchObject([rating]);
});
