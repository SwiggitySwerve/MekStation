/**
 * What a platoon and a battle armor squad need after a battle: troopers are
 * replaced and never repaired, and only the last one takes the unit with him.
 */
import type { ICampaign } from '@/types/campaign/Campaign';
import type { ICampaignOptions } from '@/types/campaign/CampaignOptions';
import type { IUnitCombatState } from '@/types/campaign/UnitCombatState';
import type { ICombatOutcome } from '@/types/combat/CombatOutcome';

import { adaptUnitFromData } from '@/engine/adapters/CompendiumAdapter';
import { soloWorkshopOrders } from '@/lib/campaign/recovery/soloWorkshop';
import { isBeyondRepair } from '@/lib/finances/beyondRepair';
import { createDefaultCampaignOptions } from '@/types/campaign/createDefaultCampaignOptions';
import { createContract } from '@/types/campaign/Mission';
import { createInitialCombatState } from '@/types/campaign/UnitCombatState';

import type { IOutcomeUnitWritePlan } from '../../battleUnitManifest';

import elementals from '../../../../../../../public/data/units/battlearmor/Elemental Battle Armor [AP Gauss](Sqd5).json';
import platoon from '../../../../../../../public/data/units/infantry/aa-jump-infantry-292nd-league-regulars.json';
import { offerBattleLosses } from '../../contracts/battleLossCompensation';
import { breakParts } from '../../maintenance/maintenanceDamage';
import {
  designFacts,
  unitMaxStateFromAdapted,
} from '../../maxState/unitMaxStateResolver';
import { recoverWreck } from '../beyondRepair';
import { buildTicketsFromUnitState } from '../repairQueueBuilder';
import { subtractOutstandingRepairWork } from '../repairQueueBuilder.reconcile';
import { completeRepairTicket } from '../repairTicketLifecycle';
import { orderedPartPrice, supplyPrice, unitPartOrder } from '../supplyPrice';

const options = createDefaultCampaignOptions();

const limitsOf = (design: object) =>
  unitMaxStateFromAdapted(
    'unit',
    adaptUnitFromData(design as Parameters<typeof adaptUnitFromData>[0]),
    designFacts(design),
  );
const squadLimits = limitsOf(elementals);
const platoonLimits = limitsOf(platoon);
const strength = platoonLimits.maxStructurePerLocation.platoon!;

function whole(limits: typeof squadLimits): IUnitCombatState {
  return createInitialCombatState({
    unitId: 'unit',
    armorPerLocation: limits.maxArmorPerLocation,
    structurePerLocation: limits.maxStructurePerLocation,
  });
}

/** Trooper 1 lost four points of armor, trooper 2 is dead. */
const hurtSquad: IUnitCombatState = {
  ...whole(squadLimits),
  currentArmorPerLocation: {
    ...squadLimits.maxArmorPerLocation,
    trooper_1: squadLimits.maxArmorPerLocation.trooper_1! - 4,
    trooper_2: 0,
  },
  currentStructurePerLocation: {
    ...squadLimits.maxStructurePerLocation,
    trooper_2: 0,
  },
  destroyedLocations: ['trooper_2'],
};
const hurtPlatoon: IUnitCombatState = {
  ...whole(platoonLimits),
  currentStructurePerLocation: { platoon: strength - 9 },
};

const ticketsFor = (state: IUnitCombatState, limits: typeof squadLimits) =>
  buildTicketsFromUnitState({
    state,
    maxState: limits,
    matchId: 'battle',
    createdAt: '3050-01-01T00:00:00.000Z',
  });

const wants = (state: IUnitCombatState, limits: typeof squadLimits) =>
  ticketsFor(state, limits).map(({ kind, location, partsRequired }) => [
    kind,
    location,
    partsRequired[0]?.partId,
    partsRequired[0]?.quantity,
  ]);

const SUIT = 'Battle Suit, Elemental Battle Armor [AP Gauss]';

it('asks a soldier for each one lost, and a suit of the design with its armor', () => {
  expect(wants(hurtPlatoon, platoonLimits)).toEqual([
    ['structure', 'platoon', 'replacement-trooper', 9],
  ]);
  const full = squadLimits.maxArmorPerLocation.trooper_2;
  expect(wants(hurtSquad, squadLimits)).toEqual([
    ['armor', 'trooper_1', 'battle-armor-pt', 4],
    ['armor', 'trooper_2', 'battle-armor-pt', full],
    ['structure', 'trooper_2', SUIT, 1],
  ]);
});

it('is lost only with its last trooper', () => {
  expect(isBeyondRepair(hurtSquad, squadLimits)).toBe(false);
  expect(isBeyondRepair(hurtPlatoon, platoonLimits)).toBe(false);

  const gone: IUnitCombatState = {
    ...whole(platoonLimits),
    currentStructurePerLocation: { platoon: 0 },
    destroyedLocations: ['platoon'],
    combatReady: false,
  };
  expect(isBeyondRepair(gone, platoonLimits)).toBe(true);
  // Winning the field brings no one back.
  expect(recoverWreck(gone, platoonLimits)).toBe(gone);
  expect(ticketsFor(gone, platoonLimits)).toEqual([]);
});

it('has the employer pay for a wiped-out platoon, not for one with losses', () => {
  const steps = { salvage: 0, support: 13, transport: 0, command: 7 };
  const contract = {
    ...createContract({
      id: 'contract',
      name: 'Hold the Line',
      employerId: 'davion',
      targetId: 'liao',
    }),
    terms: { offered: steps, agreed: steps, fullPay: 1_000_000 },
  };
  const before = {
    options,
    missions: new Map([[contract.id, contract]]),
    finances: { transactions: [] },
    unitMaxStates: { unit: platoonLimits },
    unitCombatStates: { unit: whole(platoonLimits) },
  } as unknown as ICampaign;
  const offers = (troopers: number) =>
    offerBattleLosses({
      before,
      after: {
        ...before,
        unitCombatStates: {
          unit: {
            ...whole(platoonLimits),
            currentStructurePerLocation: { platoon: troopers },
            combatReady: troopers > 0,
          },
        },
      },
      outcome: {
        matchId: 'battle',
        contractId: 'contract',
        report: { units: [] },
      } as unknown as ICombatOutcome,
      plan: {
        writes: [{ delta: { unitId: 'unit' }, rosterUnitId: 'unit' }],
      } as unknown as IOutcomeUnitWritePlan,
    }).campaign.battleLossOffers;
  expect(offers(1)).toBeUndefined();
  // Support step 13 pays half of the price new.
  expect(offers(0)).toMatchObject([
    { amount: Math.round(platoonLimits.newPrice!.cBills / 2) },
  ]);
});

it('prices a soldier as a recruit, by the settings for hiring', () => {
  // Two months of a soldier's 750 C-bills (RecruitmentCosts.java:42,
  // CampaignOptions.java:160).
  const paid: ICampaignOptions = { ...options, baseSalarySoldier: 750 };
  expect(orderedPartPrice(paid, 'replacement-trooper', 9)).toBe(13_500);
  expect(
    orderedPartPrice(
      { ...paid, payForRecruitment: false },
      'replacement-trooper',
      9,
    ),
  ).toBe(0);
  expect(
    orderedPartPrice(
      { ...paid, payForRepairs: false },
      'replacement-trooper',
      9,
    ),
  ).toBe(13_500);
});

it('prices a suit and its armor by the design, without training', () => {
  const { suitPart, partPrices } = squadLimits.newPrice!;
  expect(suitPart).toBe(SUIT);
  const armor = 10 * 10_000;
  const suit = partPrices!['battle-suit-elemental-battle-armor-ap-gauss']!;
  expect(partPrices!['battle-armor']).toBe(10_000);
  // Medium chassis, three jump MP and an AP Gauss rifle, for each of five.
  expect(suit).toBeGreaterThanOrEqual(100_000 + 3 * 75_000);
  // A whole new squad also pays training and the Clan's better structure.
  expect(5 * (suit + armor)).toBeLessThan(squadLimits.newPrice!.cBills);

  const campaign = {
    options,
    repairQueue: ticketsFor(hurtSquad, squadLimits),
    unitMaxStates: { unit: squadLimits },
  } as unknown as ICampaign;
  expect(unitPartOrder(campaign, SUIT).listed).toBe(suit);
  expect(unitPartOrder({ ...campaign, repairQueue: [] }, SUIT).refusal).toMatch(
    /no open repair/,
  );
});

it('pays the recruit who wears a new suit, and sells a suit without him', () => {
  const paid: ICampaignOptions = { ...options, baseSalaryBattleArmor: 960 };
  const design = squadLimits.newPrice!;
  const listed =
    design.partPrices!['battle-suit-elemental-battle-armor-ap-gauss']!;
  const bought = (changed: Partial<ICampaignOptions>, quantity = 2) =>
    supplyPrice(
      { ...paid, ...changed },
      'structure',
      SUIT,
      quantity,
      design,
      listed,
    );
  const suits = bought({ payForRecruitment: false });
  expect(suits).toBeGreaterThan(0);
  // Two months of a trooper's salary each (RecruitmentCosts.java:42).
  expect(bought({})).toBe(suits + 2 * 2 * 960);
  expect(bought({ payForRepairs: false })).toBe(2 * 2 * 960);
  expect(bought({}, 0)).toBe(0);
  // A suit in stores is sold for the suit alone.
  expect(orderedPartPrice(paid, SUIT, 2)).toBe(
    orderedPartPrice({ ...paid, payForRecruitment: false }, SUIT, 2),
  );
});

it.each([
  ['squad', hurtSquad, squadLimits],
  ['platoon', hurtPlatoon, platoonLimits],
] as const)('brings a %s back to full strength', (_, hurt, limits) => {
  const tickets = ticketsFor(hurt, limits);
  // Work already on order is not ordered again after the next battle.
  expect(
    ticketsFor(subtractOutstandingRepairWork(hurt, limits, tickets), limits),
  ).toEqual([]);

  const restored = tickets.reduce((state, ticket) => {
    const done = completeRepairTicket(
      ticket,
      ticket.partsRequired.map(({ partId, quantity }, index) => ({
        inventoryId: `${ticket.ticketId}-${index}`,
        partId,
        partName: partId,
        quantity,
        source: 'acquisition',
        acquiredAt: '',
      })),
      state,
      limits,
      '',
    );
    if (done.kind === 'blocked') throw new Error(done.reason);
    return done.state!;
  }, hurt);
  expect(restored).toMatchObject({
    currentArmorPerLocation: limits.maxArmorPerLocation,
    currentStructurePerLocation: limits.maxStructurePerLocation,
    destroyedLocations: [],
    combatReady: true,
  });
});

it('quotes the replacements in the Solo workshop, with days and a price', () => {
  const campaign = {
    options: { ...options, baseSalarySoldier: 750 },
    currentDate: new Date('3050-01-02T00:00:00.000Z'),
    repairQueue: ticketsFor(hurtPlatoon, platoonLimits),
    unitCombatStates: { unit: hurtPlatoon },
    unitMaxStates: { unit: platoonLimits },
    partsInventory: [],
    missions: new Map(),
    personnel: new Map(),
    forces: new Map(),
  } as unknown as ICampaign;
  const [service] = soloWorkshopOrders(
    campaign,
    [
      {
        unitId: 'unit',
        unitName: 'League Regulars',
        chassisVariant: '',
        readiness: 'Damaged',
      },
    ],
    new Map([['unit', {}]]),
  );
  expect(service).toMatchObject({
    cost: 13_500,
    details: ['Take in 9 replacement troopers', expect.any(String)],
  });
  expect(service!.blocked).toBeUndefined();
  expect(service!.days).toBeGreaterThan(0);
  expect(service!.workshop!.unitCombatStates.unit).toMatchObject({
    currentStructurePerLocation: { platoon: strength },
  });
});

it('never loses a trooper to maintenance', () => {
  const worst = () => 99;
  expect(breakParts(platoonLimits, undefined, worst, '3050-01-02')).toBe(
    undefined,
  );
  const broken = breakParts(squadLimits, undefined, worst, '3050-01-02');
  expect(broken!.state.currentStructurePerLocation).toEqual(
    squadLimits.maxStructurePerLocation,
  );
  expect(broken!.state.destroyedLocations).toEqual([]);
});
