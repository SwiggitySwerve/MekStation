/** One repair job for each place, done as far as stores go: repair/RULES.md. */
import type { ICampaign } from '@/types/campaign/Campaign';
import type { IPartsInventoryItem } from '@/types/campaign/PartsInventory';
import type { IRepairTicket } from '@/types/campaign/RepairTicket';

import { repairProgressProcessor } from '@/lib/campaign/processors/repairProgressProcessor';
import { createCampaign } from '@/types/campaign/Campaign';
import { createInitialCombatState } from '@/types/campaign/UnitCombatState';

import { ticketsFilledFromStores } from '../partsNeeded';

const UNIT = 'unit-1';
const DAY = new Date('3025-02-10T00:00:00.000Z');
const NEXT = new Date('3025-02-11T00:00:00.000Z');
const ARMOR = 'standard-armor-pt';

function job(
  id: string,
  points: number,
  rest: Partial<IRepairTicket> = {},
): IRepairTicket {
  return {
    ticketId: id,
    unitId: UNIT,
    kind: 'armor',
    location: 'left_arm',
    pointsToRestore: points,
    expectedHours: points * 0.1,
    partsRequired: [{ partId: ARMOR, quantity: points, matched: false }],
    source: 'maintenance',
    matchId: null,
    createdAt: `3025-01-0${id.length}T00:00:00.000Z`,
    status: 'queued',
    ...rest,
  };
}

const structure = (id: string, points: number, rest = {}) =>
  job(id, points, {
    kind: 'structure',
    expectedHours: points * 0.5,
    partsRequired: [
      {
        partId: 'internal-structure-left_arm',
        quantity: points,
        matched: false,
      },
    ],
    ...rest,
  });

const reload = (id: string, rounds: number) =>
  job(id, rounds, {
    kind: 'ammo',
    location: undefined,
    ammoBinId: 'ac-20@left_arm#0',
    expectedHours: 0.5,
    partsRequired: [
      { partId: 'ammo-ac-20@left_arm#0', quantity: rounds, matched: false },
    ],
  });

const stock = (partId: string, quantity: number): IPartsInventoryItem => ({
  inventoryId: `lot-${partId}`,
  partId,
  partName: partId,
  quantity,
  source: 'acquisition',
  acquiredAt: DAY.toISOString(),
});

function campaignWith(
  repairQueue: readonly IRepairTicket[],
  partsInventory: readonly IPartsInventoryItem[] = [],
  left: { armor?: number; structure?: number; rounds?: number } = {},
): ICampaign {
  const limits = {
    unitId: UNIT,
    maxArmorPerLocation: { left_arm: 100 },
    maxStructurePerLocation: { left_arm: 20, center_torso: 30 },
    maxAmmoPerBin: { 'ac-20@left_arm#0': 10 },
  };
  return {
    ...createCampaign('Joined', 'mercenary'),
    currentDate: DAY,
    repairQueue,
    partsInventory,
    unitMaxStates: { [UNIT]: limits },
    unitCombatStates: {
      [UNIT]: {
        ...createInitialCombatState({
          unitId: UNIT,
          armorPerLocation: { left_arm: left.armor ?? 0 },
          structurePerLocation: {
            left_arm: left.structure ?? 1,
            center_torso: 30,
          },
          ammoPerBin: { 'ac-20@left_arm#0': left.rounds ?? 0 },
        }),
      },
    },
  };
}

const run = (campaign: ICampaign, day = DAY) =>
  repairProgressProcessor.process(campaign, day);
const open = ({ repairQueue = [] }: ICampaign) =>
  repairQueue.filter(
    ({ status }) => status !== 'completed' && status !== 'cancelled',
  );
const armorOf = ({ unitCombatStates }: ICampaign) =>
  unitCombatStates[UNIT].currentArmorPerLocation.left_arm;
const lines = (events: readonly { description: string }[]) =>
  events.map(({ description }) => description);

describe('jobs of one place', () => {
  it('become one, which asks for all of their points', () => {
    const { campaign, events } = run(
      campaignWith([job('a', 5), job('bb', 3), structure('ccc', 2)]),
    );

    expect(open(campaign)).toEqual([
      expect.objectContaining({
        ticketId: 'a',
        pointsToRestore: 8,
        expectedHours: 0.8,
        partsRequired: [{ partId: ARMOR, quantity: 8, matched: false }],
        status: 'parts-needed',
      }),
      expect.objectContaining({ ticketId: 'ccc', pointsToRestore: 2 }),
    ]);
    expect(lines(events)).toEqual([
      'Repairs of unit-1: 2 jobs joined into 1',
      'Repair blocked for unit-1: 2 repairs wait for parts',
    ]);
  });

  it('keep the one already begun, with the hours worked on all of them', () => {
    const { campaign } = run(
      campaignWith([
        job('a', 5),
        job('bb', 40, { status: 'in-progress', remainingHours: 3 }),
        job('ccc', 40, { status: 'in-progress', remainingHours: 2 }),
      ]),
    );

    const [kept, ...others] = open(campaign);
    expect(others).toEqual([]);
    expect(kept.ticketId).toBe('bb');
    expect(kept.pointsToRestore).toBe(85);
    // 1 and 2 of the 8.5 hours were worked before.
    expect(kept.remainingHours).toBeCloseTo(5.5);
  });

  it('never ask for more than the damage', () => {
    const { campaign } = run(
      campaignWith([job('a', 8), job('bb', 8)], [], { armor: 90 }),
    );
    expect(open(campaign)).toEqual([
      expect.objectContaining({
        pointsToRestore: 10,
        expectedHours: 1,
        partsRequired: [{ partId: ARMOR, quantity: 10, matched: false }],
      }),
    ]);
  });

  it('are left alone at other places, for other units and for parts', () => {
    const part = (id: string) =>
      job(id, 1, { kind: 'component', componentName: 'Medium Laser' });
    const queue = [
      job('a', 5),
      job('bb', 5, { location: 'head' }),
      job('ccc', 5, { unitId: 'unit-2' }),
      part('dddd'),
      part('eeeee'),
    ];
    const { campaign, events } = run(campaignWith(queue));
    expect(open(campaign).map(({ ticketId }) => ticketId)).toEqual(
      queue.map(({ ticketId }) => ticketId),
    );
    expect(lines(events).filter((line) => /joined/.test(line))).toEqual([]);
  });

  it('are not said to be joined when only today brought more damage', () => {
    const { campaign, events } = run(
      campaignWith([job('a', 5), job('bb', 3, { createdAt: DAY.toJSON() })]),
    );
    expect(open(campaign)).toHaveLength(1);
    expect(lines(events)).toEqual([
      'Repair blocked for unit-1: 1 repair waits for parts',
    ]);
  });

  it('do not take the same id for two jobs', () => {
    const { campaign } = run(campaignWith([job('a', 5), job('a', 3)]));
    expect(campaign.repairQueue).toEqual([
      expect.objectContaining({ ticketId: 'a', pointsToRestore: 8 }),
    ]);
  });
});

describe('the same day again, or on another device', () => {
  const start = () =>
    campaignWith(
      [
        job('a', 5),
        job('bb', 40, { status: 'in-progress', remainingHours: 3 }),
      ],
      [stock(ARMOR, 7)],
    );

  it('gives the same result', () => {
    const first = run(start());
    const copy = JSON.parse(JSON.stringify(start())) as ICampaign;
    const other = run({
      ...start(),
      repairQueue: copy.repairQueue,
      unitCombatStates: copy.unitCombatStates,
    });
    expect(other.campaign.repairQueue).toEqual(first.campaign.repairQueue);
    expect(other.campaign.unitCombatStates).toEqual(
      first.campaign.unitCombatStates,
    );
    expect(other.events).toEqual(first.events);
  });

  it('joins nothing and takes nothing a second time', () => {
    const { campaign } = run(start());
    const again = run(campaign);
    expect(armorOf(campaign)).toBe(7);
    expect(armorOf(again.campaign)).toBe(7);
    expect(open(again.campaign)).toEqual(open(campaign));
    expect(lines(again.events)).toEqual([
      'Repair blocked for unit-1: 1 repair waits for parts',
    ]);
  });
});

describe('a job stores hold too little for', () => {
  it('restores the armor there is, and the rest when more arrives', () => {
    const first = run(campaignWith([job('a', 20)], [stock(ARMOR, 7)]));
    expect(armorOf(first.campaign)).toBe(7);
    expect(first.campaign.partsInventory).toEqual([]);
    expect(open(first.campaign)).toEqual([
      expect.objectContaining({
        ticketId: 'a',
        pointsToRestore: 13,
        expectedHours: 1.3,
        partsRequired: [{ partId: ARMOR, quantity: 13, matched: false }],
        status: 'parts-needed',
      }),
    ]);
    expect(lines(first.events)).toContain(
      'Repair blocked for unit-1: 1 repair waits for parts',
    );

    const second = run(
      { ...first.campaign, partsInventory: [stock(ARMOR, 13)] },
      NEXT,
    );
    expect(armorOf(second.campaign)).toBe(20);
    expect(open(second.campaign)).toEqual([]);
    expect(lines(second.events)).toEqual(['Repair completed for unit-1']);
  });

  it('goes on the next day when the shift ends first', () => {
    const first = run(campaignWith([job('a', 100)], [stock(ARMOR, 90)]));
    expect(armorOf(first.campaign)).toBe(0);
    expect(first.campaign.partsInventory?.[0].quantity).toBe(90);

    const second = run(first.campaign, NEXT);
    expect(armorOf(second.campaign)).toBe(90);
    const [rest] = open(second.campaign);
    expect(rest).toMatchObject({ pointsToRestore: 10, expectedHours: 1 });
    expect(rest.remainingHours).toBeUndefined();
  });

  it('keeps hours worked beyond the points there are parts for', () => {
    const begun = job('a', 60, { status: 'in-progress', remainingHours: 2 });
    const { campaign } = run(campaignWith([begun], [stock(ARMOR, 10)]));
    // 4 of 6 hours were worked, 1 of them for these ten points.
    const [rest] = open(campaign);
    expect(rest).toMatchObject({ pointsToRestore: 50, expectedHours: 5 });
    expect(rest.remainingHours).toBeCloseTo(2);
  });

  it('loads the rounds there are', () => {
    const { campaign } = run(
      campaignWith([reload('a', 10)], [stock('ammo-ac-20@left_arm#0', 4)]),
    );
    expect(
      campaign.unitCombatStates[UNIT].ammoRemaining['ac-20@left_arm#0'],
    ).toBe(4);
    expect(open(campaign)).toEqual([
      expect.objectContaining({ pointsToRestore: 6, expectedHours: 0.5 }),
    ]);
  });

  it('waits for all of its structure', () => {
    const parts = [stock('internal-structure-left_arm', 3)];
    const { campaign } = run(campaignWith([structure('a', 5)], parts));
    expect(campaign.partsInventory).toEqual(parts);
    expect(open(campaign)).toEqual([
      expect.objectContaining({ pointsToRestore: 5, status: 'parts-needed' }),
    ]);
  });

  it('takes its armor before the list promises it to a later job', () => {
    const queue = [job('a', 20), job('bb', 5, { location: 'head' })];
    const filled = (points: number) =>
      Array.from(ticketsFilledFromStores(queue, [stock(ARMOR, points)]));
    expect(filled(7)).toEqual([]);
    expect(filled(25)).toEqual(['a', 'bb']);
  });
});
