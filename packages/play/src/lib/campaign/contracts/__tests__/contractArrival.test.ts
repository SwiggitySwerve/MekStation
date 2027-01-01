/** A contract starts when the company is there: contracts/RULES.md, "The start". */
import type { ICampaign } from '@/types/campaign/Campaign';
import type { IContract } from '@/types/campaign/Mission';

import { stagedContract } from '@/lib/campaign/contracts/__tests__/contractCompletion.fixtures';
import { loadStarMap, starMap } from '@/lib/starmap/starMap';
import {
  buildStarmapTravelPreview,
  departForSystem,
} from '@/lib/starmap/starmapTravelPreview';
import { createCampaign } from '@/types/campaign/Campaign';
import { AtBContractType } from '@/types/campaign/contracts/contractTypes';
import { MissionStatus } from '@/types/campaign/enums/MissionStatus';
import { TransactionType } from '@/types/campaign/enums/TransactionType';
import {
  AtBMoraleLevel,
  CombatRole,
} from '@/types/campaign/scenario/scenarioTypes';

import type { IDayEvent } from '../../dayPipeline';

import { campaignDayStores } from '../../__tests__/campaignDayStores.test-helpers';
import {
  addCampaignDays,
  campaignDaysBetween,
  nextCampaignDay,
} from '../../campaignCalendar';
import {
  selectActiveContracts,
  selectSignedContracts,
} from '../../campaignCommandSelectors';
import { createCampaignRootForce } from '../../campaignRootForce';
import { getDayPipeline } from '../../dayPipeline';
import { rentFacilities } from '../../facilities/rentals';
import {
  deserializeCampaignBody,
  serializeCampaign,
} from '../../persistence/serializeCampaign';
import { registerBuiltinProcessors } from '../../processors';
import {
  moveUnreachedStarts,
  signedContract,
  unstartedContractRefusal,
  wayToContract,
} from '../contractArrival';
import { campaignDay } from '../contractBattles';

const TODAY = new Date('3025-01-01T00:00:00.000Z');
const TERM = 90;
/** Terra to Dieron is one jump: 9.1 days out and 8.5 days in. */
const TO_DIERON = 18;

const ID = 'contract-s1';

/** An offer on Dieron, as the market makes it: a term, but no rules yet. */
function offer(systemId = 'Dieron'): IContract {
  const {
    lifecycle: _lifecycle,
    lifecycleRulesVersion: _version,
    ...made
  } = stagedContract(TERM, 300_000_00);
  return {
    ...made,
    systemId,
    employerId: 'Davion',
    targetId: 'Kurita',
    status: MissionStatus.PENDING,
    atbContractType: AtBContractType.GUERRILLA_WARFARE,
    moraleLevel: AtBMoraleLevel.STALEMATE,
  };
}

function company(changes: Partial<ICampaign> = {}): ICampaign {
  const campaign = createCampaign('Arrival Company', 'mercenary', {
    startingFunds: 50_000_000,
    payForMaintenance: true,
    payForSalaries: false,
    unitMarketMethod: 'none',
    contractMarketMethod: 'none',
    useAtBScenarios: true,
    useFatigue: true,
    rentedKitchenPrice: 1_000,
  });
  const root = createCampaignRootForce({
    id: 'force-root',
    name: 'Arrival Company',
    unitIds: ['unit-1'],
    createdAt: TODAY.toISOString(),
    updatedAt: TODAY.toISOString(),
  });
  return {
    ...campaign,
    id: 'campaign-arrival',
    rootForceId: root.id,
    forces: new Map([[root.id, root]]),
    combatTeams: [
      { forceId: root.id, role: CombatRole.PATROL, battleChance: 100 },
    ],
    rngSeed: 7,
    currentDate: TODAY,
    currentSystemId: 'terra',
    ...changes,
  };
}

/** `campaign` with the offer signed today. */
function sign(campaign: ICampaign, made = offer()): ICampaign {
  const contract = {
    ...signedContract(campaign, made),
    status: MissionStatus.ACTIVE,
  };
  return {
    ...campaign,
    missions: new Map(campaign.missions).set(contract.id, contract),
  };
}

const contractOf = (campaign: ICampaign) =>
  campaign.missions.get(ID) as IContract;
const startOf = (campaign: ICampaign) =>
  new Date(contractOf(campaign).startDate!);
const lengthOf = (campaign: ICampaign) =>
  campaignDaysBetween(
    startOf(campaign),
    new Date(contractOf(campaign).endDate!),
  );

function live(campaign: ICampaign, days: number) {
  const events: IDayEvent[] = [];
  let current = campaign;
  for (let day = 0; day < days; day += 1) {
    const result = getDayPipeline().processDay(current);
    current = result.campaign;
    events.push(...result.events);
  }
  return {
    campaign: current,
    events,
    moves: events.filter(({ type }) => type === 'contract_dates_moved'),
  };
}

const contractIncome = ({ finances }: ICampaign) =>
  finances.transactions.filter(
    ({ type }) => type === TransactionType.ContractPayment,
  );

function setOff(campaign: ICampaign, systemId: string): ICampaign {
  const preview = buildStarmapTravelPreview(
    campaign,
    systemId,
    campaignDayStores,
  );
  return departForSystem(campaign, preview);
}

beforeAll(async () => {
  await loadStarMap();
  registerBuiltinProcessors(campaignDayStores);
});

describe('signing', () => {
  it('starts today where the company is, and after the journey elsewhere', () => {
    const here = sign(company({ currentSystemId: 'dieron' }));
    expect(startOf(here)).toEqual(TODAY);
    expect(lengthOf(here)).toBe(TERM);

    const away = sign(company());
    expect(startOf(away)).toEqual(addCampaignDays(TODAY, TO_DIERON));
    expect(lengthOf(away)).toBe(TERM);
    expect(contractOf(away).lifecycleRulesVersion).toBe(3);
    expect(contractOf(away).lifecycle?.termDays).toBe(TERM);
  });

  it('counts the days still to go for a company on its way there', () => {
    const campaign = company({
      currentSystemId: 'dieron',
      arrivesOn: '3025-01-06T00:00:00.000Z',
    });
    expect(wayToContract(campaign, offer())).toEqual({ days: 5 });
  });

  it('says so when no JumpShip gets there, and starts at once on an unknown world', () => {
    const cutOff = jest
      .spyOn(starMap(), 'routeBetween')
      .mockReturnValue(undefined);
    const away = sign(company());
    expect(wayToContract(company(), offer())).toEqual({
      days: 30,
      unreachable: true,
    });
    const { events } = moveUnreachedStarts({
      ...away,
      currentDate: addCampaignDays(startOf(away), -1),
    });
    expect(events[0].description).toContain(
      'because no JumpShip can reach Dieron',
    );
    cutOff.mockRestore();
    expect(wayToContract(company(), offer('Nowhere at All'))).toEqual({
      days: 0,
    });
  });
});

describe('a company that never sets off', () => {
  it('meets no enemy, earns nothing, and finds the start moved only when it comes', () => {
    const signed = sign(company());
    const { campaign, events, moves } = live(signed, 100);

    // The start day is looked at on the evening before it.
    expect(moves).toHaveLength(Math.floor(100 / TO_DIERON));
    expect(moves[0]).toMatchObject({
      severity: 'warning',
      description: `Contract "S1" now starts on ${campaignDay(addCampaignDays(TODAY, 2 * TO_DIERON))}, because the company is not at Dieron yet. It lasts as long as before.`,
    });
    const contract = contractOf(campaign);
    expect(contract.status).toBe(MissionStatus.ACTIVE);
    expect(startOf(campaign) > campaign.currentDate).toBe(true);
    expect(lengthOf(campaign)).toBe(TERM);
    expect(contract.battles ?? []).toEqual([]);
    expect(contract.lifecycle).toEqual(contractOf(signed).lifecycle);
    expect(contract.moraleLevel).toBe(AtBMoraleLevel.STALEMATE);
    expect(contractIncome(campaign)).toEqual([]);
    expect(
      events.filter(
        ({ type, data }) =>
          type !== 'contract_dates_moved' && data?.contractId === ID,
      ),
    ).toEqual([]);

    // The same contract under the older rules does all of it from here.
    const { lifecycle } = contractOf(signed);
    const older = live(
      {
        ...signed,
        missions: new Map([
          [
            ID,
            {
              ...contractOf(signed),
              lifecycleRulesVersion: 2,
              startDate: TODAY.toISOString(),
              endDate: addCampaignDays(TODAY, 200).toISOString(),
              lifecycle: { ...lifecycle!, termDays: 200 },
            },
          ],
        ]),
      },
      100,
    ).campaign;
    expect(contractIncome(older).length).toBeGreaterThan(0);
    expect(contractOf(older).battles?.length).toBeGreaterThan(0);
  });

  it('keeps a start still ahead where it is', () => {
    const signed = sign(company());
    const { campaign, moves } = live(signed, TO_DIERON - 1);
    expect(moves).toEqual([]);
    expect(startOf(campaign)).toEqual(startOf(signed));
  });

  it('can rent nothing there and is refused a battle', () => {
    const signed = sign(company());
    expect(rentFacilities(signed, contractOf(signed), { kitchens: 1 })).toBe(
      'This contract is not running.',
    );
    const there = sign(company({ currentSystemId: 'dieron' }));
    expect(
      rentFacilities(there, contractOf(there), { kitchens: 1 }),
    ).toHaveProperty('missions');
    expect(selectSignedContracts(signed)).toHaveLength(1);
    expect(selectActiveContracts(signed)).toEqual([]);
    const refusal = (date: Date) =>
      unstartedContractRefusal(contractOf(signed), date);
    expect(refusal(TODAY)).toBe(
      'This contract has not started. Its battles come once the company is at Dieron.',
    );
    expect(refusal(startOf(signed))).toBeUndefined();
  });
});

describe('a company that travels', () => {
  it('finds the contract running from the day it arrives, for its full length', () => {
    const { campaign, moves } = live(
      setOff(sign(company()), 'dieron'),
      TO_DIERON,
    );
    expect(moves).toEqual([]);
    expect(startOf(campaign)).toEqual(campaign.currentDate);
    expect(selectActiveContracts(campaign)).toHaveLength(1);
    expect(contractIncome(campaign)).toEqual([]);

    const later = live(campaign, 31).campaign;
    expect(contractIncome(later)).toHaveLength(1);
  });

  it('finds the start moved to its arrival when it left late', () => {
    const waited = live(sign(company()), 10).campaign;
    const { campaign, moves } = live(setOff(waited, 'dieron'), TO_DIERON);
    expect(moves).toHaveLength(1);
    expect(startOf(campaign)).toEqual(campaign.currentDate);
    expect(lengthOf(campaign)).toBe(TERM);
  });

  it('starts over when the company leaves a running contract', () => {
    const there = live(sign(company({ currentSystemId: 'dieron' })), 40);
    expect(there.moves).toEqual([]);
    const gone = setOff(there.campaign, 'terra');
    const { missions, events } = moveUnreachedStarts(gone);
    const moved = missions.get(ID) as IContract;
    expect(new Date(moved.startDate!) > gone.currentDate).toBe(true);
    expect(events[0].description).toContain('the company has left Dieron');
    expect(
      campaignDaysBetween(new Date(moved.startDate!), new Date(moved.endDate!)),
    ).toBe(TERM);
    // What was paid stays paid, and is not paid again.
    expect(moved.lifecycle).toEqual(contractOf(there.campaign).lifecycle);
  });
});

describe('contracts whose dates stay', () => {
  const moved = (contract: IContract, currentDate = TODAY) =>
    moveUnreachedStarts(
      company({ currentDate, missions: new Map([[contract.id, contract]]) }),
    );

  it('is any contract signed under the older rules', () => {
    for (const lifecycleRulesVersion of [undefined, 1, 2]) {
      const older = {
        ...stagedContract(TERM),
        lifecycleRulesVersion,
        systemId: 'Dieron',
      } as IContract;
      const { missions, events } = moved(older);
      expect(missions.get(older.id)).toBe(older);
      expect(events).toEqual([]);
      expect(
        selectActiveContracts(
          company({ missions: new Map([[older.id, older]]) }),
        ),
      ).toEqual([older]);
    }
  });

  it('is a contract already running in a saved campaign, through a reload and a hundred days away', () => {
    const signed = sign(company());
    for (const lifecycleRulesVersion of [undefined, 1, 2]) {
      const { lifecycle, ...rest } = contractOf(signed);
      const running = {
        ...rest,
        lifecycleRulesVersion,
        ...(lifecycleRulesVersion === 2 && {
          lifecycle: { ...lifecycle!, termDays: 200 },
        }),
        startDate: addCampaignDays(TODAY, -30).toISOString(),
        endDate: addCampaignDays(TODAY, 170).toISOString(),
      } as IContract;
      const saved = JSON.parse(
        JSON.stringify(
          serializeCampaign({ ...signed, missions: new Map([[ID, running]]) }),
        ),
      );
      const { campaign, moves } = live(deserializeCampaignBody(saved), 100);
      expect(moves).toEqual([]);
      expect(contractOf(campaign)).toMatchObject({
        status: MissionStatus.ACTIVE,
        startDate: running.startDate,
        endDate: running.endDate,
      });
      expect(contractOf(campaign).lifecycleRulesVersion).toBe(
        lifecycleRulesVersion,
      );
    }
  });

  it('is a contract that is over, or whose end has come', () => {
    const contract = contractOf(sign(company()));
    const over = { ...contract, status: MissionStatus.SUCCESS };
    const start = new Date(contract.startDate!);
    expect(moved(over, start).missions.get(ID)).toBe(over);

    const lastDay = addCampaignDays(new Date(contract.endDate!), -1);
    expect(nextCampaignDay(lastDay)).toEqual(new Date(contract.endDate!));
    expect(moved(contract, lastDay).missions.get(ID)).toBe(contract);
  });
});

describe('a contract saved by a name the world has lost', () => {
  // Adhara is called Trip from 3040.
  const later = new Date('3045-03-01T00:00:00.000Z');

  it('is refused a battle and moved under the name of the day', () => {
    const signed = sign(company({ currentDate: later }), offer('Adhara'));
    expect(
      unstartedContractRefusal(contractOf(signed), signed.currentDate),
    ).toBe(
      'This contract has not started. Its battles come once the company is at Trip.',
    );
    const eve = new Date(startOf(signed));
    eve.setUTCDate(eve.getUTCDate() - 1);
    const { events } = moveUnreachedStarts({ ...signed, currentDate: eve });
    expect(events[0]?.description).toContain('is not at Trip yet');
  });
});
