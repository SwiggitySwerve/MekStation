/** The game master sets a unit's condition between battles. */
import type { ICampaign } from '@/types/campaign/Campaign';
import type { IRepairTicket } from '@/types/campaign/RepairTicket';
import type {
  IUnitCombatState,
  IUnitMaxState,
} from '@/types/campaign/UnitCombatState';
import type { IGmCampaignUnitConditionCorrection } from '@/types/interventions';

import { buildGmCampaignProjectedEffect } from '@/lib/interventions/GmCampaignInterventionPreview';
import { applyGmCampaignProjectedEffects } from '@/lib/interventions/GmCampaignInterventionProjection';
import { createInitialCombatState } from '@/types/campaign/UnitCombatState';

import { repairProgressProcessor } from '../../processors/repairProgressProcessor';
import { buildTicketsFromUnitState } from '../repairQueueBuilder';
import { isActiveRepairTicket } from '../repairTicketLifecycle';
import {
  correctUnitCondition,
  type UnitConditionResult,
  unitConditionValues,
} from '../unitConditionCorrection';

const BIN = 'left_torso-0-srm-4-ammo';
const MAX: IUnitMaxState = {
  unitId: 'unit-1',
  maxArmorPerLocation: {
    center_torso: 30,
    center_torso_rear: 10,
    left_torso: 20,
    left_torso_rear: 8,
    left_arm: 16,
    head: 9,
  },
  maxStructurePerLocation: {
    center_torso: 21,
    left_torso: 14,
    left_arm: 11,
    head: 3,
  },
  maxAmmoPerBin: { [BIN]: 25 },
};
const WHOLE = createInitialCombatState({
  unitId: 'unit-1',
  armorPerLocation: MAX.maxArmorPerLocation,
  structurePerLocation: MAX.maxStructurePerLocation,
  ammoPerBin: MAX.maxAmmoPerBin,
});

type Campaign = Parameters<typeof correctUnitCondition>[0];

const campaignWith = (
  state: Partial<IUnitCombatState> = {},
  more: Partial<Campaign> = {},
): Campaign => ({
  currentDate: new Date('3025-02-01T00:00:00.000Z'),
  unitCombatStates: { 'unit-1': { ...WHOLE, ...state } },
  unitMaxStates: { 'unit-1': MAX },
  repairQueue: [],
  ...more,
});

const correct = (
  campaign: Campaign,
  set: Omit<IGmCampaignUnitConditionCorrection, 'family' | 'unitId'>,
): UnitConditionResult =>
  correctUnitCondition(campaign, {
    family: 'unit-condition',
    unitId: 'unit-1',
    ...set,
  });

function done(result: UnitConditionResult) {
  if ('refusal' in result) throw new Error(result.refusal);
  return result;
}
const refusal = (result: UnitConditionResult) =>
  'refusal' in result ? result.refusal : undefined;

it('lists the places from the head down, whatever order is saved', () => {
  const keys = (kind: string, max: IUnitMaxState): string[] =>
    unitConditionValues(WHOLE, max).flatMap((value) =>
      value.kind === kind ? [value.key] : [],
    );
  expect(keys('armor', MAX)).toEqual([
    'head',
    'center_torso',
    'center_torso_rear',
    'left_torso',
    'left_torso_rear',
    'left_arm',
  ]);
  const vehicle = { Turret: 9, Front: 12, Rear: 8 };
  expect(keys('armor', { ...MAX, maxArmorPerLocation: vehicle })).toEqual(
    Object.keys(vehicle),
  );
});

const armorOrder = (more: Partial<IRepairTicket> = {}): IRepairTicket => ({
  ticketId: 'order-1',
  unitId: 'unit-1',
  kind: 'armor',
  location: 'left_arm',
  pointsToRestore: 10,
  expectedHours: 1,
  partsRequired: [
    { partId: 'standard-armor-pt', quantity: 10, matched: false },
  ],
  source: 'combat',
  matchId: 'match-1',
  createdAt: '3025-01-20T00:00:00.000Z',
  status: 'queued',
  ...more,
});

describe('values', () => {
  it('sets armor, structure and ammunition within the design', () => {
    const { state } = done(
      correct(campaignWith(), {
        armor: { left_arm: 4, center_torso_rear: 0 },
        structure: { left_arm: 5 },
        ammo: { [BIN]: 7 },
      }),
    );
    expect(state).toMatchObject({
      currentArmorPerLocation: {
        left_arm: 4,
        center_torso: 30,
        center_torso_rear: 0,
      },
      currentStructurePerLocation: { left_arm: 5 },
      ammoRemaining: { [BIN]: 7 },
      destroyedLocations: [],
      combatReady: true,
      lastUpdated: '3025-02-01T00:00:00.000Z',
    });
  });

  it.each([
    [{ armor: { left_arm: 17 } }, 'from 0 to 16'],
    [{ armor: { left_arm: -1 } }, 'from 0 to 16'],
    [{ structure: { left_arm: 2.5 } }, 'from 0 to 11'],
    [{ ammo: { [BIN]: NaN } }, 'from 0 to 25'],
    [{ armor: { tail: 1 } }, 'no tail Armor'],
    [{ armor: { left_arm: 16 } }, 'Change a value first.'],
    [{}, 'Change a value first.'],
    [{ setReady: true }, 'Change a value first.'],
  ])('refuses %j', (set, why) => {
    expect(refusal(correct(campaignWith(), set))).toContain(why);
  });

  it('sets only readiness when the design is not known', () => {
    const campaign = campaignWith(
      { combatReady: false },
      { unitMaxStates: undefined },
    );
    expect(refusal(correct(campaign, { armor: { left_arm: 1 } }))).toContain(
      'only its readiness',
    );
    expect(done(correct(campaign, { setReady: true })).state.combatReady).toBe(
      true,
    );
  });

  it('refuses a unit in a battle that is not settled', () => {
    const units = { u: { rosterUnitId: 'unit-1' } };
    const campaign = campaignWith({}, {
      battleUnitManifests: { m: { units, complete: true } },
    } as never);
    expect(refusal(correct(campaign, { armor: { left_arm: 1 } }))).toContain(
      'not settled yet',
    );
  });
});

describe('structure at zero', () => {
  it('destroys the location with both sides of its armor and its arm', () => {
    const { state } = done(
      correct(campaignWith(), { structure: { left_torso: 0 } }),
    );
    expect(state.currentArmorPerLocation).toMatchObject({
      left_torso: 0,
      left_torso_rear: 0,
      left_arm: 0,
      center_torso: 30,
    });
    expect(state.currentStructurePerLocation).toMatchObject({
      left_torso: 0,
      left_arm: 0,
    });
    expect(state.ammoRemaining).toEqual({ [BIN]: 0 });
    expect([...state.destroyedLocations].sort()).toEqual([
      'left_arm',
      'left_torso',
    ]);
    expect(state.combatReady).toBe(true);
  });

  it('is taken back by giving the location structure', () => {
    const lost = done(
      correct(campaignWith(), { structure: { left_torso: 0 } }),
    ).state;
    const campaign = campaignWith(lost);
    expect(refusal(correct(campaign, { structure: { left_arm: 3 } }))).toBe(
      'Left Arm is lost with Left Torso. Give that location structure as well.',
    );
    expect(refusal(correct(campaign, { armor: { left_torso_rear: 3 } }))).toBe(
      'Left Torso is destroyed and holds no armor. Give it structure as well.',
    );
    expect(refusal(correct(campaign, { ammo: { [BIN]: 5 } }))).toBe(
      'Left Torso is destroyed and holds no ammunition. Give it structure as well.',
    );
    const { state } = done(
      correct(campaign, { structure: { left_torso: 14, left_arm: 3 } }),
    );
    expect(state.destroyedLocations).toEqual([]);
    // Its rounds are bought again, not given back.
    expect(state.ammoRemaining).toEqual({ [BIN]: 0 });
  });

  it('loses the unit with its center torso, and ends its repairs', () => {
    const campaign = campaignWith(
      {},
      {
        repairQueue: [
          armorOrder(),
          armorOrder({ ticketId: 'part', kind: 'component' }),
          armorOrder({ ticketId: 'other', unitId: 'unit-2' }),
        ],
      },
    );
    const { state, repairs } = done(
      correct(campaign, { structure: { center_torso: 0 } }),
    );
    expect(state.combatReady).toBe(false);
    expect(repairs.map(({ after }) => [after.ticketId, after.status])).toEqual([
      ['order-1', 'cancelled'],
      ['part', 'cancelled'],
    ]);
    expect(
      refusal(
        correct(campaign, { structure: { center_torso: 0 }, setReady: true }),
      ),
    ).toContain('cannot be ready');
    expect(
      refusal(
        correct(campaignWith({ ...state }), {
          structure: { left_arm: 3 },
          setReady: true,
        }),
      ),
    ).toContain('cannot be ready');
  });
});

describe('readiness', () => {
  it('brings back a lost unit, also one left on the field', () => {
    const { state } = done(
      correct(campaignWith({ combatReady: false, leftOnField: true }), {
        setReady: true,
      }),
    );
    expect(state.combatReady).toBe(true);
    expect(state).not.toHaveProperty('leftOnField');
  });

  it('returns a recovered wreck once nothing on it is broken', () => {
    const wreck = campaignWith({
      combatReady: false,
      wreckRecovered: true,
      currentStructurePerLocation: { ...MAX.maxStructurePerLocation, head: 1 },
    });
    expect(done(correct(wreck, { armor: { head: 1 } })).state.combatReady).toBe(
      false,
    );
    const { state } = done(correct(wreck, { structure: { head: 3 } }));
    expect(state.combatReady).toBe(true);
    expect(state).not.toHaveProperty('wreckRecovered');
  });
});

describe('repairs', () => {
  const hurt = { ...MAX.maxArmorPerLocation, left_arm: 6 };
  const open = (...repairQueue: IRepairTicket[]) =>
    campaignWith({ currentArmorPerLocation: hurt }, { repairQueue });

  it('cancels the repair of a place that is whole again', () => {
    const { repairs } = done(
      correct(open(armorOrder()), { armor: { left_arm: 16 } }),
    );
    expect(repairs.map(({ after }) => after.status)).toEqual(['cancelled']);
  });

  it('gives an open repair the new amount and keeps the hours worked', () => {
    const order = armorOrder({ status: 'in-progress', remainingHours: 0.6 });
    const { repairs } = done(
      correct(open(order, armorOrder({ ticketId: 'order-2' })), {
        armor: { left_arm: 1 },
      }),
    );
    expect(repairs).toHaveLength(2);
    expect(repairs[0].after).toMatchObject({
      ticketId: 'order-1',
      status: 'in-progress',
      pointsToRestore: 15,
      expectedHours: 1.5,
      partsRequired: [{ partId: 'standard-armor-pt', quantity: 15 }],
    });
    expect(repairs[0].after.remainingHours).toBeCloseTo(1.1);
    expect(repairs[1].after).toMatchObject({
      ticketId: 'order-2',
      status: 'cancelled',
    });
  });

  it('adds a repair where none is open, under an id of its own', () => {
    const used = armorOrder({
      ticketId: 'ticket-manual-unit-1-armor-left_arm',
      status: 'completed',
    });
    const { repairs } = done(correct(open(used), { armor: { left_arm: 4 } }));
    expect(repairs).toEqual([
      {
        after: expect.objectContaining({
          ticketId: 'ticket-manual-unit-1-armor-left_arm-2',
          source: 'manual',
          matchId: null,
          pointsToRestore: 12,
          status: 'queued',
        }),
      },
    ]);
  });

  it('leaves the repairs of unchanged places and of equipment alone', () => {
    const { repairs } = done(
      correct(
        open(armorOrder(), armorOrder({ ticketId: 'p', kind: 'component' })),
        { armor: { head: 8 } },
      ),
    );
    expect(repairs.map(({ after }) => after.location)).toEqual(['head']);
  });
});

describe('a unit that was beyond repair', () => {
  const LASER = {
    location: 'left_torso',
    slot: 1,
    name: 'Medium Laser',
    componentType: 'weapon',
    destroyedAt: 'match-1',
  } as const;
  const HURT = {
    currentArmorPerLocation: { ...MAX.maxArmorPerLocation, left_arm: 6 },
    destroyedComponents: [LASER],
  };
  const openRepair: IRepairTicket = {
    ticketId: 'order-1',
    unitId: 'unit-1',
    kind: 'armor',
    location: 'left_arm',
    pointsToRestore: 10,
    expectedHours: 1,
    partsRequired: [
      { partId: 'standard-armor-pt', quantity: 10, matched: false },
    ],
    source: 'combat',
    matchId: 'match-1',
    createdAt: '3025-01-20T00:00:00.000Z',
    status: 'queued',
  };

  /** The campaign after each correction in turn, as the ledger applies it. */
  const corrected = (
    campaign: Campaign,
    ...sets: readonly Parameters<typeof correct>[1][]
  ): Campaign =>
    sets.reduce((now, set) => {
      const { state, repairs } = done(correct(now, set));
      const queue = new Map(now.repairQueue?.map((t) => [t.ticketId, t]));
      for (const { after } of repairs) queue.set(after.ticketId, after);
      return {
        ...now,
        unitCombatStates: { 'unit-1': state },
        repairQueue: Array.from(queue.values()),
      };
    }, campaign);

  const work = (tickets: readonly IRepairTicket[] | undefined) =>
    (tickets ?? [])
      .filter(isActiveRepairTicket)
      .map(({ kind, location, pointsToRestore }) => [
        kind,
        location,
        pointsToRestore,
      ])
      .sort();
  const allWork = ({ unitCombatStates }: Campaign) =>
    work(
      buildTicketsFromUnitState({
        state: unitCombatStates['unit-1'],
        maxState: MAX,
        matchId: null,
        createdAt: '',
      }),
    );

  it.each([
    [
      'its frame destroyed by mistake and given back',
      campaignWith(HURT, { repairQueue: [openRepair] }),
      [
        { structure: { center_torso: 0 } },
        { structure: { center_torso: 10 }, setReady: true },
      ],
    ],
    [
      'lost in battle and set ready',
      campaignWith({ ...HURT, combatReady: false }),
      [{ setReady: true }],
    ],
    [
      'given structure first and set ready second',
      campaignWith({
        combatReady: false,
        destroyedLocations: ['center_torso'],
        currentStructurePerLocation: {
          ...MAX.maxStructurePerLocation,
          center_torso: 0,
        },
      }),
      [{ structure: { center_torso: 10 } }, { setReady: true }],
    ],
    [
      'with a repair still open',
      campaignWith(
        { ...HURT, combatReady: false },
        { repairQueue: [openRepair] },
      ),
      [{ setReady: true }],
    ],
  ])('gets repairs for all its damage: %s', (_, campaign, sets) => {
    const next = corrected(campaign, ...sets);
    expect(next.unitCombatStates['unit-1'].combatReady).toBe(true);
    expect(allWork(next).length).toBeGreaterThan(0);
    expect(work(next.repairQueue)).toEqual(allWork(next));
  });
});

it('leaves work on a repair whose hours are already done', () => {
  const { repairs } = done(
    correct(
      campaignWith(
        {
          currentArmorPerLocation: { ...MAX.maxArmorPerLocation, left_arm: 6 },
        },
        {
          repairQueue: [
            {
              ticketId: 'order-1',
              unitId: 'unit-1',
              kind: 'armor',
              location: 'left_arm',
              pointsToRestore: 10,
              expectedHours: 1,
              remainingHours: 0.1,
              partsRequired: [],
              source: 'combat',
              matchId: 'match-1',
              createdAt: '3025-01-20T00:00:00.000Z',
              status: 'in-progress',
            },
          ],
        },
      ),
      { armor: { left_arm: 14 } },
    ),
  );
  // The Solo workshop takes no repair without hours left.
  expect(repairs.map(({ after }) => after.remainingHours)).toEqual([0.1]);
});

describe('in the ledger', () => {
  function approve(campaign: Campaign, armor: number): ICampaign {
    const state = { id: 'c', ...campaign } as ICampaign;
    const built = buildGmCampaignProjectedEffect(
      'post-combat',
      {
        correction: {
          family: 'unit-condition',
          unitId: 'unit-1',
          armor: { left_arm: armor },
        },
        privateMetadata: { reason: 'Ruling' },
      },
      state,
    );
    if (!built.effect) throw new Error(built.reason);
    return applyGmCampaignProjectedEffects(state, [
      built.effect,
      ...(built.additionalEffects ?? []),
    ]);
  }

  it('stores only kinds an older version knows, and the repair then heals', () => {
    const next = approve(
      campaignWith({}, {
        partsInventory: [
          {
            inventoryId: 'armor',
            partId: 'standard-armor-pt',
            name: 'Armor',
            quantity: 40,
            source: 'manual',
          },
        ],
        finances: { transactions: [] },
      } as never),
      4,
    );
    expect(
      next.gmInterventionEvents?.map(({ family, publicSummary }) => [
        family,
        publicSummary,
      ]),
    ).toEqual([
      [
        'base-unit-state',
        'unit-1 corrected by the GM: Left Arm Armor 16 to 4.',
      ],
      ['repair-ticket', 'Repair of unit-1 - Left Arm Armor added by the GM.'],
    ]);
    const { campaign } = repairProgressProcessor.process(
      JSON.parse(JSON.stringify(next), (key, value) =>
        key === 'currentDate' ? new Date(value as string) : value,
      ) as ICampaign,
      new Date('3025-02-02T00:00:00.000Z'),
    );
    expect(campaign.unitCombatStates['unit-1'].currentArmorPerLocation).toEqual(
      MAX.maxArmorPerLocation,
    );
    expect(campaign.partsInventory?.[0].quantity).toBe(28);
  });
});
