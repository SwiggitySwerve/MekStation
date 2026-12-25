/** Which units of a contract battle come later, and when. */
import type { ICampaign } from '@/types/campaign/Campaign';
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';
import type { IContractBattle } from '@/types/campaign/ContractBattle';
import type { IForce } from '@/types/campaign/Force';

import {
  withLanceUnder,
  withNewForce,
  withUnitInForce,
} from '@/lib/campaign/campaignForces';
import { applyPreset } from '@/lib/campaign/presetService';
import { createCampaign } from '@/types/campaign/Campaign';
import { CampaignPilotStatus } from '@/types/campaign/CampaignPilotStatus';
import { CampaignPreset } from '@/types/campaign/CampaignPreset';
import { CampaignType } from '@/types/campaign/CampaignType';
import { createHostCoopSession } from '@/types/campaign/CoopSession';
import { createDefaultCampaignOptions } from '@/types/campaign/createDefaultCampaignOptions';
import { ForceRole, FormationLevel } from '@/types/campaign/enums';
import { createContract, type IContract } from '@/types/campaign/Mission';
import { AtBMoraleLevel } from '@/types/campaign/scenario/scenarioTypes';

import {
  type IReinforcementTerms,
  missionArrivals,
  reinforcementTarget,
  reinforcementTerms,
} from '../missionArrivals';

const AT = '3025-01-01T00:00:00.000Z';
const BATTLE = { id: 'scn-1', forceId: 'alpha' } as IContractBattle;

/**
 * Alpha and Bravo are lances of one company, Recon and Fire are not. Each has
 * two units, `alpha-1` crewed by pilot `alpha-1` and so on.
 */
function company(
  options: Partial<ICampaign['options']> = {
    reinforcementsArriveLater: true,
  },
  terms: Partial<IContract> = {},
): ICampaign {
  const contract = {
    ...createContract({
      id: 'contract-1',
      name: 'Border Raid',
      employerId: 'Davion',
      targetId: 'Kurita',
    }),
    ...terms,
  };
  const base = createCampaign('Gray Dawn', 'mercenary', options);
  let forces = new Map<string, IForce>([
    [
      base.rootForceId,
      {
        id: base.rootForceId,
        name: 'Regiment',
        subForceIds: [],
        unitIds: [],
        forceType: ForceRole.STANDARD,
        formationLevel: FormationLevel.REGIMENT,
        createdAt: AT,
        updatedAt: AT,
      },
    ],
  ]);
  const take = (next: ReturnType<typeof withNewForce>) => {
    if (typeof next === 'string') throw new Error(next);
    forces = next;
  };
  const now = () => ({ ...base, forces });
  take(
    withNewForce(now(), {
      id: 'first',
      name: 'First Company',
      at: AT,
      level: FormationLevel.COMPANY,
    }),
  );
  for (const id of ['alpha', 'bravo', 'recon', 'fire']) {
    take(withNewForce(now(), { id, name: id, at: AT }));
    for (const unit of ['1', '2'])
      take(
        withUnitInForce(now(), {
          unitId: `${id}-${unit}`,
          forceId: id,
          at: AT,
        }),
      );
  }
  for (const forceId of ['alpha', 'bravo'])
    take(withLanceUnder(now(), { forceId, parentId: 'first', at: AT }));
  return {
    ...now(),
    id: 'campaign-1',
    rngSeed: 7,
    missions: new Map([[contract.id, contract]]),
  } as ICampaign;
}

const person = (pilotId: string, more: Partial<ICampaignRosterEntry> = {}) =>
  ({
    pilotId,
    pilotName: pilotId,
    rankIndex: 0,
    status: CampaignPilotStatus.Active,
    ...more,
  }) as ICampaignRosterEntry;

const termsOf = (
  campaign: ICampaign,
  pilots: readonly ICampaignRosterEntry[] = [],
  battle: IContractBattle | undefined = BATTLE,
) =>
  reinforcementTerms(campaign, 'contract-1', battle, {
    pilots,
    units: pilots.map(({ pilotId }) => ({ unitId: pilotId, pilotId })),
  });

const punctual = (terms: IReinforcementTerms | undefined) =>
  terms && { ...terms, delayOf: () => 1 as const };

const SPEEDS = new Map([
  ['recon-1', 8],
  ['recon-2', 5],
  ['fire-1', 3],
]);

it('starts the whole company of the battle’s lance on the map', () => {
  expect([...termsOf(company())!.present].toSorted()).toEqual([
    'alpha-1',
    'alpha-2',
    'bravo-1',
    'bravo-2',
  ]);
});

it('starts a lance of no company alone', () => {
  const terms = termsOf(company(), [], { ...BATTLE, forceId: 'recon' });
  expect([...terms!.present].toSorted()).toEqual(['recon-1', 'recon-2']);
});

it('brings each other force with its slowest unit among those sent', () => {
  const terms = punctual(termsOf(company()));
  expect(
    missionArrivals(terms, ['alpha-1', 'recon-1', 'recon-2', 'fire-1'], SPEEDS),
  ).toEqual(
    new Map([
      ['recon-1', { turn: 5, delayed: false }],
      ['recon-2', { turn: 5, delayed: false }],
      ['fire-1', { turn: 8, delayed: false }],
    ]),
  );
  expect(missionArrivals(terms, ['alpha-1', 'recon-1'], SPEEDS)).toEqual(
    new Map([['recon-1', { turn: 3, delayed: false }]]),
  );
});

it('takes off the Strategy of the company’s commander, nobody else’s', () => {
  const terms = punctual(
    termsOf(company(), [
      person('alpha-1', { rankIndex: 1, strategy: 1 }),
      person('bravo-1', { rankIndex: 5, strategy: 2 }),
      person('recon-1', { rankIndex: 9, strategy: 10 }),
    ]),
  );
  expect(
    missionArrivals(terms, ['alpha-1', 'recon-2'], SPEEDS).get('recon-2'),
  ).toEqual({ turn: 3, delayed: false });
});

it('puts whoever is there by turn 1 on the map', () => {
  const terms = punctual(
    termsOf(company(), [person('alpha-1', { strategy: 7 })]),
  );
  expect([
    ...missionArrivals(terms, ['alpha-1', 'recon-1', 'fire-1'], SPEEDS),
  ]).toEqual([]);
});

it('starts the first to arrive when nobody of the company is sent', () => {
  const terms = punctual(termsOf(company()));
  expect(missionArrivals(terms, ['recon-1', 'fire-1'], SPEEDS)).toEqual(
    new Map([['fire-1', { turn: 8, delayed: false }]]),
  );
});

it('holds up a force that fails its roll, the same at every look', () => {
  const alwaysLate = company(undefined, {
    // 7 + 3 for morale + 4 for skill: two dice cannot reach 14.
    moraleLevel: AtBMoraleLevel.OVERWHELMING,
    enemySkill: 6,
  });
  const late = missionArrivals(
    termsOf(alwaysLate),
    ['alpha-1', 'fire-1'],
    SPEEDS,
  );
  expect(late.get('fire-1')!.delayed).toBe(true);
  expect([16, 25]).toContain(late.get('fire-1')!.turn);
  expect(
    missionArrivals(termsOf(alwaysLate), ['alpha-1', 'fire-1'], SPEEDS),
  ).toEqual(late);
});

it('delays about as often as two dice miss 7', () => {
  const campaign = company();
  const delays = Array.from({ length: 1200 }, (_, index) =>
    termsOf(campaign, [], { ...BATTLE, id: `scn-${index}` })!.delayOf('fire'),
  );
  const share = delays.filter((delay) => delay > 1).length / delays.length;
  expect(share).toBeGreaterThan(0.37);
  expect(share).toBeLessThan(0.47);
  expect(new Set(delays)).toEqual(new Set([1, 2, 3]));
});

it('counts morale, the enemy’s skill and a liaison in the roll', () => {
  expect(reinforcementTarget({ commandRights: 'Independent' })).toBe(7);
  expect(
    reinforcementTarget({
      commandRights: 'Liaison',
      moraleLevel: AtBMoraleLevel.ROUTED,
      enemySkill: 4,
    }),
  ).toBe(5);
});

describe('everybody starts on the map', () => {
  it.each([
    ['in a campaign without the option', company({}), BATTLE],
    [
      'in co-op',
      {
        ...company(),
        coopSession: createHostCoopSession('match', 'ABCDEF'),
      },
      BATTLE,
    ],
    ['in an engagement of the player’s own', company(), undefined],
  ] as const)('%s', (_name, campaign, battle) => {
    const terms = reinforcementTerms(campaign, 'contract-1', battle, {
      pilots: [],
      units: [],
    });
    expect(terms).toBeUndefined();
    expect(missionArrivals(terms, ['alpha-1', 'fire-1'], SPEEDS).size).toBe(0);
  });
});

it('is on in a new campaign and off in one saved without it', () => {
  expect(
    applyPreset(CampaignPreset.STANDARD, CampaignType.MERCENARY)
      .reinforcementsArriveLater,
  ).toBe(true);
  expect(
    createDefaultCampaignOptions().reinforcementsArriveLater,
  ).toBeUndefined();
});
