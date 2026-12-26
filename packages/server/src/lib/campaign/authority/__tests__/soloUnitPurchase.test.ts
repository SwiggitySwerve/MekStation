/**
 * Buying a unit on the Solo desk: the campaign's own market, one payment, and
 * a unit the company can send out, repair and pay the upkeep of.
 */
import type { SoloMode } from '@/services/campaignPersistence/SoloCampaignStore';
import type { IUnitMarketOffer } from '@/types/campaign/markets/marketTypes';
import type { SerializedCampaignBody } from '@/types/campaign/SerializedCampaign';
import type { ISoloOperationDesk } from '@/types/campaign/SoloOperations';

import {
  readSoloSource,
  soloDatabase,
} from '@/lib/campaign/authority/soloAuthority';
import { enrollSoloWorkspace } from '@/lib/campaign/authority/soloWorkspace';
import {
  findSoloBattle,
  restart,
  withSoloDatabase,
} from '@/lib/campaign/battle/__tests__/soloFixture';
import {
  damagedButDeployable,
  enrollSeededCompany,
  freshAccess,
  operationSettings,
  saveProgress,
  twoUnitCompany,
} from '@/lib/campaign/battle/__tests__/soloOperationsFixture';
import { simulateSoloBattle } from '@/lib/campaign/battle/soloEncounter';
import {
  launchSoloOperation,
  prepareSoloOperation,
  soloOperationDesk,
} from '@/lib/campaign/battle/soloOperations';
import { applySoloBattle } from '@/lib/campaign/battle/soloSettlement';
import { purchaseUnit } from '@/lib/campaign/markets/unitMarket';
import { UNIT_MARKET_DESIGNS } from '@/lib/campaign/markets/unitMarketDesigns';
import { deserializeCampaignBody } from '@/lib/campaign/persistence/serializeCampaign';
import { UnitMarketType } from '@/types/campaign/markets/marketTypes';

import { assignSoloPilot } from '../soloAssignment';
import { enrollDesign } from '../soloEnrollment';
import { recoverSoloCampaign } from '../soloRecovery';
import { buySoloUnit } from '../soloUnitPurchase';

withSoloDatabase();

type Access = ReturnType<typeof freshAccess>;

const atlas: IUnitMarketOffer = {
  id: 'offer-atlas',
  unitId: 'atlas-as7-d',
  unitName: 'Atlas AS7-D',
  rarity: 'common' as IUnitMarketOffer['rarity'],
  marketType: UnitMarketType.OPEN,
  quality: 'D',
  pricePercent: 90,
  baseCost: 9_626_000,
  expirationDate: '3999-01-01',
};
const price = 8_663_400;
const boughtId = 'bought-offer-atlas';

function enroll(mode: SoloMode): Access {
  const access = freshAccess();
  enrollSoloWorkspace(access, twoUnitCompany(), mode);
  return access;
}

const body = (access: Access) =>
  readSoloSource(soloDatabase(), access).record.body;

/** Buy the Atlas and fight one battle with it, everything from one seed. */
async function fightWithBoughtUnit(mode: SoloMode, rngSeed: number) {
  const access = freshAccess();
  enrollSeededCompany(access, mode, twoUnitCompany(), {
    currentDate: '3025-01-01T00:00:00.000Z',
    rngSeed,
  });
  offer(access, [atlas]);
  buy(access, atlas.id);
  const bought = soloOperationDesk(access);
  assignSoloPilot(access, {
    kind: 'AssignPilot',
    expected: bought.head,
    unitId: boughtId,
    pilotId: bought.pilots[2].pilotId,
  });
  const desk = soloOperationDesk(access);
  const { session } = await launchSoloOperation(
    access,
    prepareSoloOperation(access, {
      ...operationSettings,
      rosterUnitIds: [boughtId],
      commandId: 'with-the-bought-unit',
      expected: desk.head,
      offerId: desk.offers[0].id,
      forceId: desk.forces[0].id,
    }),
  );
  const final = simulateSoloBattle(access, session.id, session.events.length);
  return { access, session, final };
}

function offer(
  access: Access,
  offers: readonly IUnitMarketOffer[],
  edit: (saved: SerializedCampaignBody) => SerializedCampaignBody = (b) => b,
) {
  saveProgress(access, (saved) =>
    edit({
      ...saved,
      unitMarket: offers,
      finances: { ...saved.finances, balance: 50_000_000 },
    }),
  );
}

function buy(
  access: Access,
  offerId: string,
  expected = soloOperationDesk(access).head,
) {
  buySoloUnit(access, { kind: 'Buy', expected, offerId });
}

const unitOf = (desk: ISoloOperationDesk, unitId: string) =>
  desk.units.find((one) => one.unit.unitId === unitId);

function rest(access: Access, title: string) {
  const desk = soloOperationDesk(access);
  const quote = desk.recovery!.find((one) => one.title === title)!;
  recoverSoloCampaign(access, {
    kind: 'Recover',
    expected: desk.head,
    quoteId: quote.id,
  });
  return quote;
}

it('opens the market of a new campaign with offers, the same on every look', () => {
  const access = enroll('snapshot');
  const { unitMarket } = soloOperationDesk(access);
  expect(body(access).options.unitMarketMethod).toBe('atb_monthly');
  expect(unitMarket!.offers.length).toBeGreaterThan(0);
  restart();
  expect(soloOperationDesk(access).unitMarket).toEqual(unitMarket);
});

it('keeps a campaign saved without a unit market as it was', () => {
  const access = enroll('snapshot');
  saveProgress(access, ({ unitMarket: _offers, ...saved }) => ({
    ...saved,
    options: { ...saved.options, unitMarketMethod: 'none' },
    currentDate: '3025-01-30T00:00:00.000Z',
    rosterProjection: {
      ...saved.rosterProjection!,
      pilots: saved.rosterProjection!.pilots.slice(0, 1),
    },
  }));
  expect(soloOperationDesk(access).unitMarket).toBeUndefined();
  rest(access, 'Rest for 7 days');
  expect(body(access).unitMarket).toBeUndefined();
  expect(soloOperationDesk(access).unitMarket).toBeUndefined();
});

it('replaces the offers when the days of an order reach a new month', () => {
  const access = enroll('snapshot');
  offer(access, [atlas], (saved) => ({
    ...saved,
    currentDate: '3025-01-30T00:00:00.000Z',
    rosterProjection: {
      ...saved.rosterProjection!,
      pilots: saved.rosterProjection!.pilots.slice(0, 1),
    },
  }));
  rest(access, 'Rest for 7 days');
  const { offers } = soloOperationDesk(access).unitMarket!;
  expect(offers.length).toBeGreaterThan(0);
  expect(offers.every(({ id }) => id.includes('-3025-02-01-'))).toBe(true);
});

describe.each(['snapshot', 'journal'] as const)('%s campaign', (mode) => {
  it('takes the price once and adds a unit', () => {
    const access = enroll(mode);
    offer(access, [atlas]);
    const before = soloOperationDesk(access);
    buy(access, atlas.id);
    const bought = soloOperationDesk(access);
    expect(bought.balance).toBe(before.balance - price);
    expect(bought.unitMarket!.offers).toEqual([]);
    expect(unitOf(bought, boughtId)).toMatchObject({
      unit: { unitName: 'Atlas AS7-D', unitRef: 'atlas-as7-d' },
      crewRole: expect.any(String),
      limits: { unitId: boughtId },
    });
    expect(bought.forces[0].unitIds).toContain(boughtId);
    expect(body(access).unitMaintenance![boughtId]).toMatchObject({
      quality: 'D',
    });

    restart();
    // The reply was lost: the same proposal, with the old head, changes nothing.
    buy(access, atlas.id, before.head);
    expect(soloOperationDesk(access)).toEqual(bought);
  });

  it('adds a unit that can fight and be repaired', async () => {
    const { access, session } = await findSoloBattle({
      needs: 'armor damage to the bought Atlas',
      firstSeed: 1,
      play: (seed) => fightWithBoughtUnit(mode, seed),
      fits: ({ final }) => damagedButDeployable(final, boughtId),
    });
    applySoloBattle(access, session.id);
    const after = soloOperationDesk(access);
    expect(unitOf(after, boughtId)!.condition).toBeDefined();
    expect(after.recovery!.some((one) => one.unitId === boughtId)).toBe(true);
  });

  it('pays the upkeep of the bought unit', () => {
    const access = enroll(mode);
    offer(access, [atlas], (saved) => ({
      ...saved,
      rosterProjection: {
        ...saved.rosterProjection!,
        pilots: saved.rosterProjection!.pilots.slice(0, 1),
      },
    }));
    const upkeep = () =>
      soloOperationDesk(access).recovery!.find(
        (one) => one.title === 'Rest for 7 days',
      )!.upkeep;
    const before = upkeep();
    buy(access, atlas.id);
    expect(upkeep()).toBeGreaterThan(before);
  });

  it('delivers a unit that takes days during an order', () => {
    const access = enroll(mode);
    offer(access, [{ ...atlas, transitDays: 3 }]);
    buy(access, atlas.id);
    const waiting = soloOperationDesk(access);
    expect(unitOf(waiting, boughtId)).toBeUndefined();
    expect(waiting.unitMarket!.onTheWay).toMatchObject([
      { unitId: boughtId, arrivesOn: '3025-01-04' },
    ]);
    buy(access, atlas.id);
    expect(soloOperationDesk(access)).toEqual(waiting);

    const quote = rest(access, 'Rest for 3 days');
    expect(quote.details).toContain('Atlas AS7-D arrives on 3025-01-04.');
    const arrived = soloOperationDesk(access);
    expect(unitOf(arrived, boughtId)).toMatchObject({
      unit: { unitName: 'Atlas AS7-D' },
      limits: { unitId: boughtId },
    });
    expect(arrived.forces[0].unitIds).toContain(boughtId);
    expect(arrived.unitMarket!.onTheWay).toEqual([]);
    expect(body(access).unitMaintenance![boughtId]).toMatchObject({
      quality: 'D',
    });
  });

  it('takes a swindle once and adds no unit', () => {
    const access = enroll(mode);
    offer(access, []);
    const campaign = deserializeCampaignBody(body(access));
    const crooked = Array.from({ length: 40 }, (_, index) => ({
      ...atlas,
      id: `black-${index}`,
      marketType: UnitMarketType.BLACK_MARKET,
    })).find(
      (one) =>
        purchaseUnit(
          { ...campaign, unitMarket: [one] } as typeof campaign,
          one.id,
          [],
        ).swindled,
    )!;
    offer(access, [crooked]);
    const before = soloOperationDesk(access);
    buy(access, crooked.id);
    const after = soloOperationDesk(access);
    expect(after.balance).toBeLessThan(before.balance);
    expect(after.units).toEqual(before.units);
    expect(after.transactions.at(-1)!.description).toContain('Swindled');
    buy(access, crooked.id, before.head);
    expect(soloOperationDesk(access)).toEqual(after);
  });

  it('refuses what the market refuses and writes nothing', () => {
    const access = enroll(mode);
    offer(access, [{ ...atlas, baseCost: 1e12 }]);
    const before = soloOperationDesk(access);
    expect(() => buy(access, atlas.id)).toThrow('Insufficient funds');
    expect(() => buy(access, 'somebody-else')).toThrow('Offer not found');
    expect(soloOperationDesk(access)).toEqual(before);

    offer(access, [atlas]);
    expect(() => buy(access, atlas.id, before.head)).toThrow(
      'Campaign changed',
    );
    const desk = soloOperationDesk(access);
    prepareSoloOperation(access, {
      ...operationSettings,
      commandId: 'open',
      expected: desk.head,
      offerId: desk.offers[0].id,
      forceId: desk.forces[0].id,
    });
    const staged = body(access);
    expect(() => buy(access, atlas.id)).toThrow();
    expect(body(access)).toEqual(staged);
  });
});

it('can take every design the market sells', () => {
  enroll('snapshot');
  const refused = UNIT_MARKET_DESIGNS.filter(({ id, name }) => {
    try {
      return !enrollDesign({ id: 'unit', unitRef: id, name }, '').maxState
        .crewRole;
    } catch {
      return true;
    }
  });
  expect(refused.map(({ id }) => id)).toEqual([]);
});

it('buys a combat vehicle with its own limits', () => {
  const access = enroll('snapshot');
  offer(access, [
    {
      ...atlas,
      id: 'offer-vedette',
      unitId: 'vehicles:vedette-medium-tank',
      unitName: 'Vedette Medium Tank',
      baseCost: 725_750,
    },
  ]);
  buy(access, 'offer-vedette');
  expect(
    unitOf(soloOperationDesk(access), 'bought-offer-vedette'),
  ).toMatchObject({
    unit: { unitName: 'Vedette Medium Tank' },
    limits: { unitId: 'bought-offer-vedette' },
    crewRole: expect.any(String),
  });
});
