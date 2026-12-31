import { validateCampaignIntent } from '@/lib/multiplayer/server/CampaignMatchHostIntent';
import { createCampaign, createContract } from '@/types/campaign/Campaign';
import { CampaignType } from '@/types/campaign/CampaignType';
import { MissionStatus } from '@/types/campaign/enums/MissionStatus';
import { getStandingLevel } from '@/types/campaign/factionStanding/IFactionStanding';

import { campaignDayStores } from '../../campaign/__tests__/campaignDayStores.test-helpers';
import { campaignMarketIntentContext } from '../../campaign/markets/authoritativeOffers';
import { loadStarMap, starMap } from '../starMap';
import {
  buildStarmapTravelPreview,
  departForSystem,
} from '../starmapTravelPreview';
import { closedSystemReason } from '../systemAccess';
import { travelDaysTo } from '../travelDays';

const standing = (factionId: string, regard: number) => ({
  factionId,
  regard,
  level: getStandingLevel(regard),
  accoladeLevel: 0,
  censureLevel: 0,
  history: [],
});

/** A company on Terra in 3025, outlawed by each of `outlawedBy`. */
function makeCampaign(...outlawedBy: string[]) {
  const campaign = createCampaign('Access Company', 'Davion', {
    startingFunds: 10_000_000,
    payForMaintenance: false,
    payForSalaries: false,
    unitMarketMethod: 'none',
    contractMarketMethod: 'none',
  });
  return {
    ...campaign,
    id: 'campaign-access',
    currentDate: new Date('3025-01-01T00:00:00.000Z'),
    currentSystemId: 'terra',
    factionStandings: Object.fromEntries(
      outlawedBy.map((id) => [id, standing(id, -50)]),
    ),
  };
}

const withContract = (
  campaign: ReturnType<typeof makeCampaign>,
  overrides: {
    employerId?: string;
    targetId?: string;
    systemId?: string;
    status?: MissionStatus;
  },
) => {
  const contract = createContract({
    id: 'contract-access',
    name: 'Access Contract',
    employerId: 'Davion',
    targetId: 'Liao',
    systemId: 'new-avalon',
    status: MissionStatus.ACTIVE,
    ...overrides,
  });
  return { ...campaign, missions: new Map([[contract.id, contract]]) };
};

beforeAll(loadStarMap);

describe('a faction that outlawed the company closes its systems', () => {
  it('closes a system of the faction and says why', () => {
    expect(closedSystemReason(makeCampaign('Kurita'), 'luthien')).toBe(
      'Luthien is closed to the company: it is held by Draconis Combine, where the company is outlawed.',
    );
  });

  it('keeps it open above Outlawed, or with faction standing off', () => {
    const tolerated = {
      ...makeCampaign(),
      factionStandings: { Kurita: standing('Kurita', -20) },
    };
    expect(closedSystemReason(tolerated, 'luthien')).toBeUndefined();

    const untracked = makeCampaign('Kurita');
    expect(
      closedSystemReason(
        {
          ...untracked,
          options: { ...untracked.options, trackFactionStanding: false },
        },
        'luthien',
      ),
    ).toBeUndefined();
  });

  it('keeps a system nobody controls, and a realm no contract names, open', () => {
    const campaign = makeCampaign('Davion', 'Steiner', 'Liao', 'Kurita');
    expect(closedSystemReason(campaign, 'terra')).toBeUndefined();
  });

  it.each([
    ['employs the company', { employerId: 'Kurita' }],
    ['is its target', { targetId: 'Kurita' }],
  ])('opens a system of a faction that %s', (_, sides) => {
    const campaign = withContract(makeCampaign('Kurita'), sides);
    expect(closedSystemReason(campaign, 'luthien')).toBeUndefined();
  });

  it('closes it again when that contract is over', () => {
    const campaign = withContract(makeCampaign('Kurita'), {
      targetId: 'Kurita',
      status: MissionStatus.SUCCESS,
    });
    expect(closedSystemReason(campaign, 'luthien')).toBeDefined();
  });

  it('always lets the company leave a system where it is outlawed', () => {
    const campaign = {
      ...makeCampaign('Kurita'),
      currentSystemId: 'luthien',
    };
    expect(closedSystemReason(campaign, 'terra')).toBeUndefined();
    expect(closedSystemReason(campaign, 'new-samarkand')).toBeUndefined();
  });

  it('keeps the system of a signed contract reachable past closed stops', () => {
    // Kurita holds Luthien and the way there, and is no side of the contract.
    const campaign = withContract(makeCampaign('Kurita'), {
      systemId: 'Luthien',
    });
    const preview = buildStarmapTravelPreview(
      campaign,
      'luthien',
      campaignDayStores,
    );
    const stops = preview.route.slice(1, -1);
    expect(
      stops.some(
        ({ systemId }) =>
          systemId !== undefined &&
          closedSystemReason(campaign, systemId) !== undefined,
      ),
    ).toBe(true);
    expect(preview.reasons).toEqual([]);
    expect(preview.status).toBe('ready');
  });

  it('goes around closed systems, unless the switch is off', () => {
    const campaign = makeCampaign('Kurita');
    const { options } = campaign;
    const around = buildStarmapTravelPreview(
      campaign,
      'aldrecht',
      campaignDayStores,
    );
    const through = buildStarmapTravelPreview(
      { ...campaign, options: { ...options, standingClosesSystems: false } },
      'aldrecht',
      campaignDayStores,
    );

    expect(around.status).toBe('ready');
    expect(around.jumpCount).toBeGreaterThan(through.jumpCount);
    expect(around.elapsedDays).toBeGreaterThan(through.elapsedDays);
    expect(around.travelFees.amount).toBeGreaterThan(through.travelFees.amount);
    const closedOn = ({ route }: typeof around) =>
      route.filter(
        ({ systemId }) =>
          systemId !== undefined &&
          closedSystemReason(campaign, systemId) !== undefined,
      );
    expect(closedOn(around)).toEqual([]);
    expect(closedOn(through)).not.toEqual([]);
    expect(travelDaysTo(campaign, 'aldrecht')).toBe(around.elapsedDays);
  });

  it('refuses a journey with no way around, save to a contract', () => {
    const campaign = makeCampaign('Kurita');
    const reason =
      'Every way to Beils leads through systems where the company is outlawed.';
    const preview = buildStarmapTravelPreview(
      campaign,
      'beils',
      campaignDayStores,
    );

    expect(preview.status).toBe('blocked');
    expect(preview.reasons).toEqual([`system-closed: ${reason}`]);
    // The host and the server judge by the same sentence.
    expect(closedSystemReason(campaign, 'beils')).toBe(reason);
    expect(
      closedSystemReason(
        withContract(campaign, { systemId: 'Beils' }),
        'beils',
      ),
    ).toBeUndefined();
  });

  it('refuses a closed destination, and still prices a journey under way', () => {
    const campaign = makeCampaign('Kurita');
    const preview = buildStarmapTravelPreview(
      campaign,
      'luthien',
      campaignDayStores,
    );
    expect(preview.status).toBe('blocked');
    expect(preview.reasons).toEqual([
      `system-closed: ${closedSystemReason(campaign, 'luthien')}`,
    ]);
    // A journey the co-op host already made is finished from this preview.
    const departed = departForSystem(campaign, preview);
    expect(departed.currentSystemId).toBe('luthien');
    expect(departed.finances.balance.amount).toBeLessThan(10_000_000);
  });

  it('refuses the journey where the host is judged', () => {
    const campaign = makeCampaign('Kurita');
    const context = campaignMarketIntentContext(campaign.id, () => campaign);
    const judge = (travelToSystemId: string) =>
      validateCampaignIntent(
        {
          kind: 'AdvanceDay',
          campaignId: campaign.id,
          intentId: 'intent-1',
          payload: { days: 3, travelToSystemId },
        },
        { campaignId: campaign.id, day: 1 } as never,
        'host',
        '3025-01-01T00:00:00.000Z',
        'host',
        context,
      );
    expect(judge('luthien')).toMatchObject({
      ok: false,
      reason: 'system-closed',
    });
    expect(judge('new-avalon').ok).toBe(true);
  });
});

/** The same company as a command of House Davion, at war with Kurita in 3025. */
const davionCommand = () => ({
  ...makeCampaign(),
  campaignType: CampaignType.HOUSE_COMMAND,
});

describe('a faction at war with the company closes its systems', () => {
  it('closes them and says it is war, to a House command only', () => {
    expect(closedSystemReason(davionCommand(), 'luthien')).toBe(
      "Luthien is closed to the company: it is held by Draconis Combine, at war with the company's own faction.",
    );
    expect(closedSystemReason(makeCampaign(), 'luthien')).toBeUndefined();
  });

  it('gives no escape from one enemy system into another', () => {
    const campaign = { ...davionCommand(), currentSystemId: 'luthien' };
    expect(closedSystemReason(campaign, 'new-samarkand')).toBeDefined();
  });
});

describe("a liked employer's command circuit", () => {
  const liked = () => ({
    ...makeCampaign(),
    factionStandings: { Davion: standing('Davion', 45) },
  });
  const days = (campaign: ReturnType<typeof makeCampaign>, to: string) =>
    travelDaysTo(campaign, to)!;

  it('shortens the recharges until the contract starts', () => {
    const waiting = withContract(liked(), {});
    const preview = buildStarmapTravelPreview(
      waiting,
      'new-avalon',
      campaignDayStores,
    );

    expect(preview.commandCircuit).toBe(true);
    expect(
      new Set(preview.route.slice(1, -1).map((stop) => stop.rechargeHours)),
    ).toEqual(new Set([10]));
    expect(preview.elapsedDays).toBeLessThan(days(liked(), 'new-avalon'));
    expect(days(waiting, 'new-avalon')).toBe(preview.elapsedDays);
  });

  it.each([
    [
      'the contract has started',
      { ...withContract(liked(), {}), currentSystemId: 'new-avalon' },
      'terra',
    ],
    [
      'the employer likes the company less',
      withContract(
        {
          ...liked(),
          factionStandings: { Davion: standing('Davion', 40) },
        },
        {},
      ),
      'new-avalon',
    ],
    [
      'the switch is off',
      {
        ...withContract(liked(), {}),
        options: { ...liked().options, standingCommandCircuit: false },
      },
      'new-avalon',
    ],
  ])('is not there when %s', (_, campaign, to) => {
    const preview = buildStarmapTravelPreview(campaign, to, campaignDayStores);

    expect(preview.commandCircuit).toBe(false);
    expect(preview.elapsedDays).toBe(
      days({ ...campaign, factionStandings: {} }, to),
    );
  });
});

/** Traussin's main planet is empty on 20 August 2903; others are not. */
it('closes a system whose people live off its main planet', () => {
  const campaign = {
    ...makeCampaign('Davion'),
    currentDate: new Date('2903-08-20T00:00:00.000Z'),
  };
  expect(
    starMap().findSystem('traussin', campaign.currentDate)?.population,
  ).toBe(0);
  expect(closedSystemReason(campaign, 'traussin')).toContain('outlawed');
});
