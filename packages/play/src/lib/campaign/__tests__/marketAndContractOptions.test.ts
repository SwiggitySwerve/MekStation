/** Five campaign options on contracts, parts, recruits and salvage. */
import type { ICampaign } from '@/types/campaign/Campaign';
import type { ICampaignOptions } from '@/types/campaign/CampaignOptions';
import type { ICombatOutcome } from '@/types/combat/CombatOutcome';

import { loadStarMap } from '@/lib/starmap/starMap';
import { createCampaign } from '@/types/campaign/Campaign';
import { CampaignType } from '@/types/campaign/CampaignType';
import {
  AtBContractType,
  CONTRACT_TYPE_DEFINITIONS,
} from '@/types/campaign/contracts/contractTypes';
import { CampaignPersonnelRole } from '@/types/campaign/enums/CampaignPersonnelRole';
import { MissionStatus } from '@/types/campaign/enums/MissionStatus';
import { PersonnelMarketStyle } from '@/types/campaign/markets/marketTypes';
import { createContract } from '@/types/campaign/Mission';
import { allCampaignOptionSections } from '@/types/campaign/options/workingOptions';
import { GameSide } from '@/types/gameplay/GameSessionInterfaces';

import { searchModifiers } from '../acquisition/searchPlaces';
import { generateAtBContracts } from '../contractMarket';
import { contractEmployer } from '../contracts/contractSides';
import { generateFollowupContract } from '../contracts/followUpContract';
import { createSeededRandom } from '../events/eventProbability';
import { generatePersonnelForDay } from '../markets/personnelMarket';
import { applySalvage } from '../processors/salvageProcessor';

const KEYS = [
  'restrictPartsByMission',
  'personnelMarketApplicantMultiplier',
  'variableContractLength',
  'contractSearchRadius',
  'useClanSalvageClause',
] as const;

function company(
  options: Partial<ICampaignOptions> = {},
  date = '3050-06-15',
): ICampaign {
  return {
    ...createCampaign(
      'Options',
      CampaignType.MERCENARY,
      { personnelMarketStyle: PersonnelMarketStyle.MEKHQ, ...options },
      CampaignType.MERCENARY,
    ),
    id: 'campaign-options',
    rngSeed: 42,
    currentDate: new Date(`${date}T00:00:00Z`),
  };
}

/** A campaign saved before these five options existed. */
function older(date?: string): ICampaign {
  const campaign = company({}, date);
  const options: Record<string, unknown> = { ...campaign.options };
  for (const key of KEYS) delete options[key];
  return { ...campaign, options: options as unknown as ICampaignOptions };
}

const running = (
  campaign: ICampaign,
  types: readonly AtBContractType[],
  status = MissionStatus.ACTIVE,
): ICampaign => ({
  ...campaign,
  missions: new Map(
    types.map((type, index) => [
      `contract-${index}`,
      {
        ...createContract({
          id: `contract-${index}`,
          name: type,
          employerId: 'Davion',
          targetId: 'Liao',
          status,
        }),
        atbContractType: type,
      },
    ]),
  ),
});

const partRoll = (campaign: ICampaign) =>
  searchModifiers(
    campaign,
    undefined,
    {
      id: 'order',
      partId: 'medium-laser',
      partName: 'Medium Laser',
      quantity: 1,
      availability: 'C' as never,
      isConsumable: false,
      status: 'pending',
      attempts: 0,
    },
    campaign.currentDate,
  );
const contractPartRoll = (campaign: ICampaign) =>
  partRoll(campaign).find(({ name }) => name === 'Running Contract')?.value;

const DAYS = 2000;
function recruits(campaign: ICampaign) {
  return Array.from({ length: DAYS }, (_, day) =>
    generatePersonnelForDay(
      { ...campaign, currentDate: new Date(Date.UTC(3025, 0, 1 + day)) },
      () => 0.5,
    ),
  ).flat();
}

const offers = (campaign: ICampaign) =>
  generateAtBContracts(
    campaign,
    12,
    0,
    0,
    createSeededRandom(7),
    (index) => `offer-${index}`,
  );
const days = (from?: string, to?: string) =>
  (Date.parse(to!) - Date.parse(from!)) / 86_400_000;

const rolls = Array.from({ length: 40 }, (_, index) => index / 40);
const employers = (campaign: ICampaign) =>
  new Set(
    rolls.map((roll) =>
      contractEmployer(
        { ...campaign, currentSystemId: 'luthien' } as ICampaign,
        roll,
      ),
    ),
  );

const wreck = {
  unitId: 'enemy-1',
  side: 'opponent',
  destroyed: false,
  finalStatus: 'damaged',
  armorRemaining: { CT: 10 },
  internalsRemaining: { CT: 10 },
  destroyedLocations: [],
  destroyedComponents: [],
  heatEnd: 0,
  ammoRemaining: {},
  pilotState: {
    conscious: true,
    wounds: 0,
    killed: false,
    finalStatus: 'active',
  },
};
function salvage(
  campaign: ICampaign,
  employerId = 'Davion',
  targetId = 'Wolf',
) {
  const contract = createContract({
    id: 'contract-1',
    name: 'Contract',
    employerId,
    targetId,
    salvageRights: 'Integrated',
  });
  const outcome = {
    version: 1,
    matchId: 'match-1',
    contractId: contract.id,
    scenarioId: null,
    endReason: 'objective_met',
    report: { winner: GameSide.Player, log: [] },
    unitDeltas: [wreck],
    capturedAt: '3050-06-15T00:00:00Z',
  } as unknown as ICombatOutcome;
  return applySalvage(outcome, {
    ...campaign,
    missions: new Map([[contract.id, contract]]),
  }).campaign.salvageAllocations![outcome.matchId]!;
}

describe('restrictPartsByMission', () => {
  const on = company({ restrictPartsByMission: true });

  it("takes the easiest running contract's number", () => {
    const { GARRISON_DUTY, GUERRILLA_WARFARE, CADRE_DUTY } = AtBContractType;
    expect(contractPartRoll(running(on, [GUERRILLA_WARFARE]))).toBe(3);
    expect(
      contractPartRoll(running(on, [GUERRILLA_WARFARE, GARRISON_DUTY])),
    ).toBe(-1);
    expect(contractPartRoll(running(on, [CADRE_DUTY]))).toBeUndefined();
    expect(contractPartRoll(on)).toBeUndefined();
    expect(
      contractPartRoll(running(on, [GUERRILLA_WARFARE], MissionStatus.PENDING)),
    ).toBeUndefined();
    expect(
      contractPartRoll(running(company(), [GUERRILLA_WARFARE])),
    ).toBeUndefined();
  });
});

describe('personnelMarketApplicantMultiplier', () => {
  const count = (multiplier: number) => {
    const found = recruits(
      company({ personnelMarketApplicantMultiplier: multiplier }),
    );
    const rare = found.filter(({ role }) =>
      [
        CampaignPersonnelRole.VEHICLE_CREW_VTOL,
        CampaignPersonnelRole.CONVENTIONAL_AIRCRAFT_PILOT,
        CampaignPersonnelRole.VESSEL_PILOT,
        CampaignPersonnelRole.VESSEL_GUNNER,
        CampaignPersonnelRole.VESSEL_CREW,
      ].includes(role),
    ).length;
    return { others: found.length - rare, rare };
  };

  it('scales the applicants of each day, never below a tenth', () => {
    // The shared die at 0.5 rolls 2 applicants a day.
    expect(count(1).others).toBe(2 * DAYS);
    expect(count(2.5).others).toBe(5 * DAYS);
    expect(count(0).others).toBe(0);
    expect(count(3).rare).toBeGreaterThan(2 * count(1).rare);
    expect(count(0).rare).toBeLessThan(count(1).rare);
  });
});

describe('variableContractLength', () => {
  beforeAll(async () => {
    await loadStarMap();
  });

  it('off, every offer runs the usual length and is otherwise the same', () => {
    const varied = offers(company());
    const fixed = offers(company({ variableContractLength: false }));
    for (const [index, contract] of fixed.entries()) {
      const usual =
        CONTRACT_TYPE_DEFINITIONS[contract.atbContractType!].durationMonths;
      expect(days(contract.startDate, contract.endDate)).toBe(usual * 30);
      expect(contract.atbContractType).toBe(varied[index]!.atbContractType);
      expect(contract.systemId).toBe(varied[index]!.systemId);
    }
    expect(fixed.map(({ endDate }) => endDate)).not.toEqual(
      varied.map(({ endDate }) => endDate),
    );
    const next = generateFollowupContract(
      company({ variableContractLength: false }),
      fixed[0]!,
      () => 0,
    )!;
    expect(days(next.startDate, next.endDate)).toBe(
      CONTRACT_TYPE_DEFINITIONS[next.atbContractType!].durationMonths * 30,
    );
  });
});

describe('contractSearchRadius', () => {
  beforeAll(async () => {
    await loadStarMap();
  });

  it('decides which sides are near enough to hire the company', () => {
    const near = employers(
      company({ contractSearchRadius: 100 }, '3025-01-01'),
    );
    const far = employers(company({}, '3025-01-01'));
    expect(near).toContain('Kurita');
    expect(near).not.toContain('Liao');
    expect(far).toContain('Liao');
  });
});

describe('useClanSalvageClause', () => {
  const on = (date?: string) => company({ useClanSalvageClause: true }, date);

  it('pays cash for salvage from a Clan until Tukayyid', () => {
    const taken = salvage(on());
    expect(taken.splitMethod).toBe('exchange');
    expect(taken.exchangePaid).toBeGreaterThan(0);
    expect(taken.mercenaryAward.candidates).toEqual([]);
    expect(salvage(on('3052-05-21')).splitMethod).toBe('exchange');
    expect(salvage(on('3052-05-22')).splitMethod).not.toBe('exchange');
  });

  it('asks nothing of a Clan employer or against another enemy', () => {
    expect(salvage(on(), 'Jade Falcon').splitMethod).not.toBe('exchange');
    expect(salvage(on(), 'Davion', 'Liao').splitMethod).not.toBe('exchange');
    expect(salvage(company()).splitMethod).not.toBe('exchange');
  });
});

it('changes nothing at the defaults, which the Options page shows', async () => {
  await loadStarMap();
  const contracts = [AtBContractType.GUERRILLA_WARFARE];
  expect(partRoll(running(company(), contracts))).toEqual(
    partRoll(running(older(), contracts)),
  );
  expect(recruits(company())).toEqual(recruits(older()));
  const terms = (campaign: ICampaign) =>
    offers(campaign).map(({ employerId, systemId, endDate }) => ({
      employerId,
      systemId,
      endDate,
    }));
  expect(terms(company())).toEqual(terms(older()));
  expect(salvage(company()).mercenaryAward).toEqual(
    salvage(older()).mercenaryAward,
  );

  const fields = allCampaignOptionSections(
    older().options,
    older().options,
  ).flatMap((section) => section.fields);
  expect(KEYS.map((key) => fields.find(({ id }) => id === key)?.value)).toEqual(
    [false, 1, true, 800, false],
  );
});
