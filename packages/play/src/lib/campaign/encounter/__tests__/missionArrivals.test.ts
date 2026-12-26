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
import { orderBattle } from '@/lib/campaign/contracts/contractBattles';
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
  forcesToRoll,
  type IReinforcementTerms,
  missionArrivals,
  reinforcementChances,
  reinforcementTarget,
  reinforcementTerms,
  withReinforcementRolls,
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
  terms && { ...terms, resultOf: () => ({ result: 'onTime' as const }) };

/** The battle after a launch that sends `sent`. */
const launched = (
  campaign: ICampaign,
  sent: readonly string[],
  battle: IContractBattle = BATTLE,
) => withReinforcementRolls(battle, termsOf(campaign, [], battle), sent);

/** Someone in command of Fire, without Tactics. */
const FIRE_CHIEF = [person('fire-1')];

/** Rolls of 1200 battles, each its own. */
const manyRolls = (campaign: ICampaign, pilots = FIRE_CHIEF) =>
  Array.from({ length: 1200 }, (_, index) =>
    termsOf(campaign, pilots, { ...BATTLE, id: `scn-${index}` })!.roll('fire'),
  );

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

// 7 + 3 for morale + 4 for skill: two dice cannot reach 14.
const HOPELESS = { moraleLevel: AtBMoraleLevel.OVERWHELMING, enemySkill: 6 };
// 7 - 3 - 2 - 1: two dice cannot miss 1, but a 2 still fails.
const CERTAIN = {
  moraleLevel: AtBMoraleLevel.ROUTED,
  enemySkill: 0,
  commandRights: 'Liaison' as const,
};

it('holds up a force that rolled late, by the delay it rolled', () => {
  const campaign = company();
  const late = (delay: 2 | 3) => {
    const reinforcements = {
      fire: { result: 'late' as const, delay, unitIds: ['fire-1'] },
    };
    const terms = termsOf(campaign, [], { ...BATTLE, reinforcements });
    return missionArrivals(terms, ['alpha-1', 'fire-1'], SPEEDS);
  };
  expect(late(2)).toEqual(new Map([['fire-1', { turn: 16, delayed: true }]]));
  expect(late(3)).toEqual(new Map([['fire-1', { turn: 25, delayed: true }]]));
});

it('leaves out a force that was turned back', () => {
  const reinforcements = {
    recon: { result: 'onTime' as const, unitIds: ['recon-1'] },
    fire: { result: 'turnedBack' as const, unitIds: ['fire-1'] },
  };
  const terms = termsOf(company(), [], { ...BATTLE, reinforcements });
  expect(
    missionArrivals(terms, ['alpha-1', 'recon-1', 'fire-1'], SPEEDS),
  ).toEqual(new Map([['recon-1', { turn: 3, delayed: false }]]));
});

it('rolls as often each way as the chances say', () => {
  const rolls = manyRolls(company());
  const share = (result: string) =>
    (100 * rolls.filter((roll) => roll.result === result).length) /
    rolls.length;
  const chances = termsOf(company(), FIRE_CHIEF)!.chancesOf('fire');
  // 14 of 36 rolls fail without a 2; the enemy catches one in five of those.
  expect(chances).toEqual({ onTime: 58, late: 31, caught: 8, turnedBack: 3 });
  expect(Math.abs(share('onTime') - chances.onTime)).toBeLessThan(5);
  expect(Math.abs(share('late') - chances.late)).toBeLessThan(5);
  expect(Math.abs(share('intercepted') - chances.caught)).toBeLessThan(3);
  expect(Math.abs(share('turnedBack') - chances.turnedBack)).toBeLessThan(2);
  expect(new Set(rolls.map(({ delay }) => delay))).toEqual(
    new Set([undefined, 2, 3]),
  );
});

describe('a force the enemy catches', () => {
  const chances = (
    terms: Partial<IContract>,
    pilots: readonly ICampaignRosterEntry[] = FIRE_CHIEF,
  ) => termsOf(company(undefined, terms), pilots)!.chancesOf('fire');

  it('is met more often the better the enemy’s morale', () => {
    const caughtAt = (moraleLevel: AtBMoraleLevel) =>
      chances({ moraleLevel, enemySkill: 6 }).caught;
    expect(
      [
        AtBMoraleLevel.ROUTED,
        AtBMoraleLevel.CRITICAL,
        AtBMoraleLevel.WEAKENED,
        AtBMoraleLevel.STALEMATE,
        AtBMoraleLevel.ADVANCING,
        AtBMoraleLevel.DOMINATING,
        AtBMoraleLevel.OVERWHELMING,
      ].map(caughtAt),
    ).toEqual([0, 7, 12, 17, 23, 38, 66]);
  });

  it('gets away late by its commander’s Tactics', () => {
    const terms = { moraleLevel: AtBMoraleLevel.OVERWHELMING, enemySkill: 6 };
    const led = (tactics?: number) => [person('fire-1', { tactics })];
    expect([undefined, 1, 4, 7].map((one) => chances(terms, led(one)).caught))
      // Two dice against 12, 8, 5 and 2.
      .toEqual([66, 40, 11, 0]);
    const rolls = manyRolls(company(undefined, terms), led(7));
    expect(rolls.some(({ result }) => result === 'intercepted')).toBe(false);
    const away = rolls.filter(({ evaded }) => evaded);
    expect(away.length).toBeGreaterThan(600);
    expect(away.every(({ result, delay }) => result === 'late' && delay)).toBe(
      true,
    );
  });

  it('turns back when nobody commands it', () => {
    const terms = { moraleLevel: AtBMoraleLevel.OVERWHELMING };
    expect(chances(terms, [])).toMatchObject({ caught: 0, turnedBack: 59 });
    const results = manyRolls(company(undefined, terms), []);
    expect(results.some(({ result }) => result === 'intercepted')).toBe(false);
  });

  it('cannot come before it has won its own battle, and then need not roll', () => {
    const caught = {
      ...BATTLE,
      reinforcements: {
        fire: { result: 'intercepted' as const, unitIds: ['fire-1'] },
      },
    };
    const after = (end?: 'victory' | 'defeat' | 'refused') => {
      const result = end === 'refused' ? undefined : end;
      const campaign = company();
      const contract = campaign.missions.get('contract-1') as IContract;
      const own = {
        id: 'scn-1-intercepted-fire',
        ...(result && { matchId: 'match-1' }),
        ...(end === 'refused' && { refusedOn: '3025-01-01' }),
      } as IContractBattle;
      return termsOf(
        {
          ...campaign,
          missions: new Map([
            [
              contract.id,
              {
                ...contract,
                battles: [caught, own],
                lifecycle: {
                  results: result
                    ? [{ matchId: 'match-1', appliedOn: '3025-01-01', result }]
                    : [],
                },
              } as unknown as IContract,
            ],
          ]),
        },
        [],
        caught,
      )!;
    };
    expect(after().refusalOf('fire-1')).toBe(
      'Caught on the way. It can join after winning its own battle.',
    );
    const LOST = 'Caught on the way and did not get through.';
    expect(after('defeat').refusalOf('fire-1')).toBe(LOST);
    // Declined, or its day passed.
    expect(after('refused').refusalOf('fire-1')).toBe(LOST);
    const won = after('victory');
    expect(won.refusalOf('fire-1')).toBeUndefined();
    // Its lance mate was not sent, so it did not fight its way out.
    expect(won.refusalOf('fire-2')).toBe(
      'Its force was caught on the way. Only the units sent then can still join.',
    );
    expect(forcesToRoll(won, ['fire-1'])).toEqual([]);
    expect(missionArrivals(won, ['alpha-1', 'fire-1'], SPEEDS)).toEqual(
      new Map([['fire-1', { turn: 8, delayed: false }]]),
    );
  });

  it('fights its own battle alone, all of it on the map', () => {
    const terms = termsOf(company(), [], {
      ...BATTLE,
      forceId: 'fire',
      interceptedFrom: { battleId: 'scn-1', unitIds: ['fire-1'] },
    })!;
    expect([...terms.present]).toEqual(['fire-1']);
    expect(terms.refusalOf('fire-1')).toBeUndefined();
    expect(terms.refusalOf('alpha-1')).toBe(
      'Only the force that was caught fights this battle.',
    );
    expect(forcesToRoll(terms, ['fire-1'])).toEqual([]);
  });
});

it('turns a force back on a 2 however low the target is', () => {
  expect(reinforcementTarget(CERTAIN)).toBeLessThan(2);
  expect(
    reinforcementChances({ target: 1, interception: 20, evasion: 12 }),
  ).toEqual({ onTime: 97, late: 0, caught: 0, turnedBack: 3 });
  const results = new Set(
    manyRolls(company(undefined, CERTAIN)).map(({ result }) => result),
  );
  expect(results).toEqual(new Set(['onTime', 'turnedBack']));
});

describe('a launch', () => {
  it('rolls once for each force from elsewhere and keeps its units', () => {
    const campaign = company();
    const sent = ['alpha-1', 'recon-1', 'recon-2', 'fire-1'];
    expect(forcesToRoll(termsOf(campaign)!, sent)).toEqual(['recon', 'fire']);
    const battle = launched(campaign, sent);
    expect(battle.reinforcements).toEqual({
      recon: {
        ...termsOf(campaign)!.roll('recon'),
        unitIds: ['recon-1', 'recon-2'],
      },
      fire: { ...termsOf(campaign)!.roll('fire'), unitIds: ['fire-1'] },
    });
    expect(forcesToRoll(termsOf(campaign, [], battle)!, sent)).toEqual([]);
  });

  it('keeps the result when the contract changed since', () => {
    const before = launched(company(undefined, HOPELESS), ['fire-1']);
    expect(before.reinforcements!.fire.result).not.toBe('onTime');
    const now = company(undefined, CERTAIN);
    expect(launched(now, ['fire-1', 'fire-2'], before).reinforcements).toEqual({
      fire: {
        ...before.reinforcements!.fire,
        unitIds: ['fire-1', 'fire-2'],
      },
    });
  });

  it('leaves a sent unit with its result when it changes forces', () => {
    const reinforcements = {
      fire: { result: 'turnedBack' as const, unitIds: ['alpha-1'] },
    };
    // Alpha-1 was in Fire when it was sent, and is in the battle's lance now.
    const terms = termsOf(company(), [], { ...BATTLE, reinforcements })!;
    expect(terms.present.has('alpha-1')).toBe(false);
    expect(terms.resultOf(terms.groupOf('alpha-1'))?.result).toBe('turnedBack');
  });

  it('records that nobody came from elsewhere', () => {
    expect(launched(company(), ['alpha-1']).reinforcements).toEqual({});
  });
});

it('keeps the rolls of a battle called off and ordered again', () => {
  const campaign = company();
  const fought = {
    ...launched(campaign, ['alpha-1', 'fire-1']),
    encounterId: 'encounter-1',
  };
  const contract = {
    ...(campaign.missions.get('contract-1') as IContract),
    battles: [{ ...fought, refusedOn: '3025-01-01' }],
  };
  expect(orderBattle(contract, BATTLE).battles).toEqual([fought]);
  // For another force Alpha would be the reinforcement: the rolls are dropped.
  expect(orderBattle(contract, { ...BATTLE, forceId: 'fire' }).battles).toEqual(
    [{ ...fought, forceId: 'fire', reinforcements: {} }],
  );
});

it('keeps the arrivals of a battle launched before results were kept', () => {
  const campaign = company();
  const rollOf = (more: Partial<IContractBattle>) =>
    termsOf(campaign, [], { ...BATTLE, ...more })!;
  // A battle whose dice show a 2, which only delayed then.
  const id = Array.from({ length: 1200 }, (_, index) => `scn-${index}`).find(
    (one) => rollOf({ id: one }).roll('fire').result === 'turnedBack',
  )!;
  const old = { ...BATTLE, id, encounterId: 'encounter-1' };
  const terms = termsOf(campaign, [], old)!;
  expect(terms.resultOf('fire')).toMatchObject({ result: 'late' });
  expect(forcesToRoll(terms, ['fire-1'])).toEqual([]);
  expect(launched(campaign, ['fire-1'], old)).toBe(old);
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
