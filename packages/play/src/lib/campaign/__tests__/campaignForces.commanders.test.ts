/** Who commands a force, and the companies lances are put into. */
import type { ICampaign } from '@/types/campaign/Campaign';
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';
import type { IForce } from '@/types/campaign/Force';

import {
  forceCommand,
  forceRuleBreaches,
  type ICommandRoster,
  withForceCommander,
  withLanceUnder,
  withNewForce,
  withoutLapsedCommanders,
  withUnitInForce,
} from '@/lib/campaign/campaignForces';
import { getCombatTeamsForContract } from '@/lib/campaign/processors/scenarioGenerationProcessor';
import { CampaignPilotStatus } from '@/types/campaign/CampaignPilotStatus';
import { CampaignType } from '@/types/campaign/CampaignType';
import { createDefaultCampaignOptions } from '@/types/campaign/createDefaultCampaignOptions';
import { FormationLevel } from '@/types/campaign/enums';
import { MarketExperienceLevel } from '@/types/campaign/markets/marketTypes';

const AT = '3025-01-01T00:00:00.000Z';

function person(
  pilotId: string,
  rankIndex: number,
  more: Partial<ICampaignRosterEntry> = {},
): ICampaignRosterEntry {
  return {
    pilotId,
    pilotName: pilotId,
    rankIndex,
    status: CampaignPilotStatus.Active,
    ...more,
  } as ICampaignRosterEntry;
}

/** Unit `u-x` is crewed by pilot `x`. */
function roster(...pilots: ICampaignRosterEntry[]): ICommandRoster {
  return {
    pilots,
    units: pilots.map(({ pilotId }) => ({ unitId: `u-${pilotId}`, pilotId })),
  };
}

function campaign(
  options: Partial<ICampaign['options']> = {},
  campaignType = CampaignType.MERCENARY,
) {
  const root: IForce = {
    id: 'root',
    name: 'Regiment',
    subForceIds: [],
    unitIds: [],
    forceType: 'standard' as IForce['forceType'],
    formationLevel: FormationLevel.REGIMENT,
    createdAt: AT,
    updatedAt: AT,
  };
  return {
    rootForceId: 'root',
    campaignType,
    options: { ...createDefaultCampaignOptions(), ...options },
    forces: new Map([[root.id, root]]),
  };
}

type Setup = ReturnType<typeof campaign>;

function done(
  base: Setup,
  forces: ReadonlyMap<string, IForce> | string,
): Setup {
  if (typeof forces === 'string') throw new Error(forces);
  return { ...base, forces: new Map(forces) };
}

const lance = (base: Setup, id: string): Setup =>
  done(base, withNewForce(base, { id, name: id, at: AT }));
const company = (base: Setup, id: string): Setup =>
  done(
    base,
    withNewForce(base, {
      id,
      name: id,
      at: AT,
      level: FormationLevel.COMPANY,
    }),
  );
const give = (base: Setup, forceId: string, pilot: string): Setup =>
  done(base, withUnitInForce(base, { unitId: `u-${pilot}`, forceId, at: AT }));
const under = (base: Setup, forceId: string, parentId: string): Setup =>
  done(base, withLanceUnder(base, { forceId, parentId, at: AT }));

const commanderOf = (
  base: Setup,
  forceId: string,
  people: ICommandRoster,
): string | undefined =>
  forceCommand(base.forces, base.forces.get(forceId)!, people).commander
    ?.pilotId;

describe('force commanders', () => {
  it("takes the senior person of a vehicle's crew, and only them", () => {
    const base = give(lance(campaign(), 'alpha'), 'alpha', 'driver');
    const crew = (gunner: ICampaignRosterEntry): ICommandRoster => ({
      pilots: [person('driver', 1), gunner],
      units: [{ unitId: 'u-driver', pilotId: 'driver', crewIds: ['gunner'] }],
    });
    const eligible = (people: ICommandRoster) =>
      forceCommand(base.forces, base.forces.get('alpha')!, people).eligible.map(
        ({ pilotId }) => pilotId,
      );
    expect(eligible(crew(person('gunner', 2)))).toEqual(['gunner']);
    // A driver chosen earlier stays in command.
    const chosen = done(
      base,
      new Map([
        ...base.forces,
        ['alpha', { ...base.forces.get('alpha')!, commanderId: 'driver' }],
      ]),
    );
    expect(commanderOf(chosen, 'alpha', crew(person('gunner', 2)))).toBe(
      'driver',
    );
    // Of equals the driver, as before crews had more than one person.
    expect(eligible(crew(person('gunner', 1)))).toEqual(['driver']);
    expect(
      eligible(crew(person('gunner', 2, { status: CampaignPilotStatus.MIA }))),
    ).toEqual(['driver']);
  });

  const people = roster(
    person('green', 1, { experienceLevel: MarketExperienceLevel.GREEN }),
    person('elite', 1, { experienceLevel: MarketExperienceLevel.ELITE }),
    person('junior', 0, { experienceLevel: MarketExperienceLevel.ELITE }),
  );

  function manned(): Setup {
    let base = lance(campaign(), 'alpha');
    for (const pilot of ['junior', 'green', 'elite'])
      base = give(base, 'alpha', pilot);
    return base;
  }

  it('gives command by rank, then by experience', () => {
    expect(commanderOf(manned(), 'alpha', people)).toBe('elite');
  });

  it('keeps the player choice while that person can command', () => {
    const base = manned();
    const chosen = done(
      base,
      withForceCommander(
        base,
        { forceId: 'alpha', pilotId: 'junior', at: AT },
        people,
      ),
    );
    expect(commanderOf(chosen, 'alpha', people)).toBe('junior');
    for (const status of [CampaignPilotStatus.KIA, CampaignPilotStatus.MIA]) {
      const without = roster(
        ...people.pilots.map((pilot) =>
          pilot.pilotId === 'junior' ? { ...pilot, status } : pilot,
        ),
      );
      expect(commanderOf(chosen, 'alpha', without)).toBe('elite');
    }
  });

  it('forgets a choice whose unit moved out of the force', () => {
    let base = lance(manned(), 'bravo');
    base = done(
      base,
      withForceCommander(
        base,
        { forceId: 'alpha', pilotId: 'junior', at: AT },
        people,
      ),
    );
    base = give(base, 'bravo', 'junior');
    const forces = withoutLapsedCommanders(base.forces, people, AT);
    expect(forces.get('alpha')!.commanderId).toBeUndefined();
  });

  it('refuses a person who is not in the force', () => {
    expect(
      withForceCommander(
        lance(manned(), 'bravo'),
        { forceId: 'bravo', pilotId: 'elite', at: AT },
        people,
      ),
    ).toBe('That person cannot command this force.');
  });

  it('takes a company commander from its lances', () => {
    let base = company(manned(), 'first');
    base = under(base, 'alpha', 'first');
    expect(commanderOf(base, 'first', people)).toBe('elite');
  });

  it('warns of a force with units and nobody to command it, if required', () => {
    const base = give(lance(campaign(), 'alpha'), 'alpha', 'nobody');
    const alpha = base.forces.get('alpha')!;
    const command = { forces: base.forces, roster: roster() };
    const breaches = (requireForceCommanders: boolean) =>
      forceRuleBreaches(
        {
          ...base,
          options: { ...base.options, requireForceCommanders },
        },
        alpha,
        () => undefined,
        command,
      );
    expect(breaches(false)).toEqual([]);
    expect(breaches(true)).toEqual(['alpha: nobody in it can command it.']);
  });
});

describe('companies', () => {
  function twoLances(options: Partial<ICampaign['options']>): Setup {
    let base = campaign(options);
    base = company(lance(lance(base, 'alpha'), 'bravo'), 'first');
    return under(base, 'alpha', 'first');
  }

  it('moves a lance into a company and back', () => {
    let base = twoLances({});
    expect(base.forces.get('alpha')!.parentForceId).toBe('first');
    expect(base.forces.get('first')!.subForceIds).toEqual(['alpha']);
    expect(base.forces.get('root')!.subForceIds).toEqual(['bravo', 'first']);
    base = under(base, 'alpha', 'root');
    expect(base.forces.get('first')!.subForceIds).toEqual([]);
    expect(base.forces.get('root')!.subForceIds).toEqual([
      'bravo',
      'first',
      'alpha',
    ]);
  });

  it('warns of one lance too many, and refuses it with rules enforced', () => {
    const warned = under(
      twoLances({ maxLancesPerCompany: 1 }),
      'bravo',
      'first',
    );
    expect(
      forceRuleBreaches(warned, warned.forces.get('first')!, () => undefined),
    ).toEqual(['first: 2 lances, and a company holds at most 1.']);
    expect(
      withLanceUnder(
        twoLances({ maxLancesPerCompany: 1, enforceFormationRules: true }),
        { forceId: 'bravo', parentId: 'first', at: AT },
      ),
    ).toBe('first: 2 lances, and a company holds at most 1.');
  });

  it('takes no unit of its own and meets no enemy beside its lances', () => {
    const base = give(twoLances({}), 'alpha', 'ace');
    expect(
      withUnitInForce(base, { unitId: 'u-two', forceId: 'first', at: AT }),
    ).toBe('Put the unit in a lance; a company holds lances.');
    const teams = getCombatTeamsForContract(
      {
        ...base,
        missions: new Map(),
        currentDate: new Date(AT),
      } as unknown as ICampaign,
      { id: 'contract' } as Parameters<typeof getCombatTeamsForContract>[1],
    );
    expect(teams.map(({ forceId }) => forceId)).toEqual(['alpha']);
  });
});
