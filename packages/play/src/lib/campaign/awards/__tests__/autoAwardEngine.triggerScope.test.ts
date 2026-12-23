/**
 * Row 2.3.86 (P3(b), master ruling 2026-12-11): a post-battle evaluation
 * grants only the categories a battle can move - KILL, SCENARIO and INJURY,
 * plus the stubbed SCENARIO_KILL, COMBAT and SURVIVAL. TIME, SKILL and RANK
 * never fire post-battle; the monthly tick still grants them. The scoping is
 * one trigger -> categories map beside `AutoAwardTrigger`, honoured by
 * `processAutoAwards`.
 */
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';
import type { IPilot } from '@/types/pilot/PilotInterfaces';

import {
  AUTO_AWARD_TRIGGER_CATEGORIES,
  AutoAwardCategory,
  createDefaultAutoAwardConfig,
  type AutoAwardTrigger,
} from '@/types/campaign/awards/autoAwardTypes';
import {
  createDefaultCampaignOptions,
  type ICampaign,
} from '@/types/campaign/Campaign';
import { CampaignPilotStatus } from '@/types/campaign/CampaignInterfaces.types';
import { CampaignType } from '@/types/campaign/CampaignType';
import { CampaignPersonnelRole } from '@/types/campaign/enums/CampaignPersonnelRole';
import { Money } from '@/types/campaign/Money';
import { PilotStatus, PilotType } from '@/types/pilot/PilotInterfaces';

import {
  campaignDayStores,
  useCampaignRosterStore,
  usePilotStore,
} from '../../__tests__/campaignDayStores.test-helpers';
import { processAutoAwards } from '../autoAwardEngine';

const PILOT = 'pilot-scope';

const POST_BATTLE = [
  AutoAwardCategory.KILL,
  AutoAwardCategory.SCENARIO,
  AutoAwardCategory.INJURY,
  AutoAwardCategory.SCENARIO_KILL,
  AutoAwardCategory.COMBAT,
  AutoAwardCategory.SURVIVAL,
  AutoAwardCategory.SERVICE,
  AutoAwardCategory.SPECIAL,
];

const campaign: ICampaign = {
  id: 'camp-scope',
  name: 'Scope Co.',
  currentDate: new Date('3025-06-15T00:00:00Z'),
  factionId: 'mercenary',
  forces: new Map(),
  rootForceId: 'root',
  missions: new Map(),
  finances: { transactions: [], balance: new Money(0) },
  factionStandings: {},
  options: {
    ...createDefaultCampaignOptions(),
    automaticAwards: true,
    autoAwardConfig: createDefaultAutoAwardConfig(),
  },
  campaignType: CampaignType.MERCENARY,
  createdAt: '3020-01-01T00:00:00Z',
  updatedAt: '3025-06-15T00:00:00Z',
  unitCombatStates: {},
};

/** Qualifies in KILL, SCENARIO, INJURY, TIME, SKILL and RANK at once. */
const entry: ICampaignRosterEntry = {
  pilotId: PILOT,
  pilotName: 'Scope',
  status: CampaignPilotStatus.Active,
  wounds: 0,
  recoveryTime: 0,
  xp: 0,
  campaignXpEarned: 0,
  campaignKills: 3,
  campaignMissions: 1,
  hireDate: new Date('3020-01-01T00:00:00Z'),
  primaryRole: CampaignPersonnelRole.PILOT,
  rankIndex: 9,
  injuries: [
    {
      id: 'inj-1',
      type: 'Burn',
      location: 'Left Arm',
      severity: 1,
      daysToHeal: 3,
      permanent: false,
      acquired: new Date('3025-06-01T00:00:00Z'),
    },
  ],
};

const pilot: IPilot = {
  id: PILOT,
  name: 'Scope',
  type: PilotType.Persistent,
  status: PilotStatus.Active,
  skills: { gunnery: 2, piloting: 2 },
  wounds: 0,
  abilities: [],
  awards: [],
  createdAt: '3020-01-01T00:00:00Z',
  updatedAt: '3020-01-01T00:00:00Z',
};

const categoriesFor = (trigger: AutoAwardTrigger): Set<AutoAwardCategory> =>
  new Set(
    processAutoAwards(campaign, trigger, campaignDayStores).map(
      (e) => e.category,
    ),
  );

beforeEach(() => {
  useCampaignRosterStore.setState({
    campaignId: campaign.id,
    pilots: [entry],
    units: [],
  });
  usePilotStore.setState({ pilots: [pilot] });
});

afterEach(() => {
  useCampaignRosterStore.setState({ campaignId: null, pilots: [], units: [] });
  usePilotStore.setState({ pilots: [] });
});

describe('P3(b): the trigger chooses the categories evaluated', () => {
  it('the map: post-battle triggers name exactly the categories a battle can move; monthly names every category', () => {
    expect([...AUTO_AWARD_TRIGGER_CATEGORIES.post_mission].sort()).toEqual(
      [...POST_BATTLE].sort(),
    );
    expect([...AUTO_AWARD_TRIGGER_CATEGORIES.post_scenario].sort()).toEqual(
      [...POST_BATTLE].sort(),
    );
    expect([...AUTO_AWARD_TRIGGER_CATEGORIES.monthly].sort()).toEqual(
      Object.values(AutoAwardCategory).sort(),
    );
  });

  it.each(['post_mission', 'post_scenario'] as const)(
    '%s grants KILL, SCENARIO and INJURY, never TIME, SKILL or RANK',
    (trigger) => {
      expect(categoriesFor(trigger)).toEqual(
        new Set([
          AutoAwardCategory.KILL,
          AutoAwardCategory.SCENARIO,
          AutoAwardCategory.INJURY,
        ]),
      );
    },
  );

  it('the monthly tick still grants TIME, SKILL and RANK as well', () => {
    expect(categoriesFor('monthly')).toEqual(
      new Set([
        AutoAwardCategory.KILL,
        AutoAwardCategory.SCENARIO,
        AutoAwardCategory.INJURY,
        AutoAwardCategory.TIME,
        AutoAwardCategory.SKILL,
        AutoAwardCategory.RANK,
      ]),
    );
  });

  it('bestAwardOnly keeps one award per category post-battle too', () => {
    const best = {
      ...campaign,
      options: {
        ...campaign.options,
        autoAwardConfig: {
          ...createDefaultAutoAwardConfig(),
          bestAwardOnly: true,
        },
      },
    };
    const kills = processAutoAwards(
      best,
      'post_mission',
      campaignDayStores,
    ).filter((e) => e.category === AutoAwardCategory.KILL);
    expect(kills.map((e) => e.awardId)).toEqual(['warrior']);
  });
});

describe('ruling (3): participantPilotIds limits the roster evaluated', () => {
  it('an empty list evaluates nobody; absent evaluates the whole roster', () => {
    expect(
      processAutoAwards(campaign, 'post_mission', campaignDayStores, {
        participantPilotIds: [],
      }),
    ).toEqual([]);
    expect(
      new Set(
        processAutoAwards(campaign, 'post_mission', campaignDayStores).map(
          (e) => e.personId,
        ),
      ),
    ).toEqual(new Set([PILOT]));
    expect(
      new Set(
        processAutoAwards(campaign, 'post_mission', campaignDayStores, {
          participantPilotIds: [PILOT],
        }).map((e) => e.personId),
      ),
    ).toEqual(new Set([PILOT]));
  });
});
