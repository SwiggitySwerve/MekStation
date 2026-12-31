import { isClanFaction } from '@/lib/starmap/factionNames';
import { loadStarMap, starMap } from '@/lib/starmap/starMap';
import { createCampaign } from '@/types/campaign/Campaign';
import { CampaignType } from '@/types/campaign/CampaignType';
import { AtBContractType } from '@/types/campaign/contracts/contractTypes';

import { generateAtBContracts } from '../../contractMarket';
import { createSeededRandom } from '../../events/eventProbability';
import { contractSystem, type IContractSides } from '../contractLocation';
import { EMPLOYER_FACTIONS } from '../contractMarketConstants';
import { contractTarget } from '../contractSides';

const date = new Date('3025-01-01T00:00:00Z');
const campaign = { currentDate: date };

function at(name: string) {
  const map = starMap();
  const system = map.findSystem(map.resolveId(name) ?? '', date);
  if (!system) throw new Error(`not on the map: ${name}`);
  return system;
}

/** Light years from the system named `name` to the closest one `code` holds. */
function lyTo(name: string, code: string): number {
  const from = at(name).position;
  return Math.min(
    ...starMap()
      .systemsOn(date)
      .filter((system) => system.factionCodes.includes(code))
      .map(({ position }) =>
        Math.hypot(position.x - from.x, position.y - from.y),
      ),
  );
}

const rolls = [0, 0.13, 0.37, 0.5, 0.71, 0.999];
const systems = (sides: IContractSides): string[] =>
  rolls.map((roll) => contractSystem(campaign, sides, roll));

beforeAll(loadStarMap);

describe('contractSystem', () => {
  it('saves a world by its id where the name of the day is another system’s', () => {
    const id = 'baltazar-iii-himmels-3025';
    const when = new Date('2900-01-01T00:00:00Z');
    const world = starMap().findSystem(id, when);
    expect(world?.name).toBe('Helbrent');
    // With no range only the company's own world is near.
    const saved = contractSystem(
      {
        currentDate: when,
        currentSystemId: id,
        options: { contractSearchRadius: 0 },
      },
      {
        employer: 'Kell Hounds',
        target: world?.faction ?? '',
        typeName: 'Raid',
      },
      0.5,
    );
    expect(saved).toBe(id);
  });

  it('sends a Davion raid on Liao to a Liao system on their border', () => {
    for (const name of systems({
      employer: 'Davion',
      target: 'Liao',
      typeName: 'Raid',
    })) {
      expect(at(name).factionCodes).toContain('CC');
      expect(lyTo(name, 'FS')).toBeLessThanOrEqual(60);
    }
  });

  it('sends Davion garrison work against Liao to a Davion system', () => {
    for (const name of systems({
      employer: 'Davion',
      target: 'Liao',
      type: AtBContractType.GARRISON_DUTY,
    })) {
      expect(at(name).factionCodes).toContain('FS');
      expect(lyTo(name, 'CC')).toBeLessThanOrEqual(60);
    }
  });

  it('keeps a retainer behind the front', () => {
    for (const name of systems({
      employer: 'Davion',
      target: 'Liao',
      type: AtBContractType.RETAINER,
    })) {
      expect(at(name).factionCodes).toContain('FS');
      expect(lyTo(name, 'CC')).toBeGreaterThan(60);
    }
  });

  it('hunts pirates in lawless space', () => {
    for (const name of systems({
      employer: 'Davion',
      target: 'Pirates',
      type: AtBContractType.PIRATE_HUNTING,
    })) {
      expect(
        at(name).factionCodes.filter(
          (code) => code !== 'ABN' && code !== 'PIR',
        ),
      ).toEqual([]);
    }
  });

  it("fights rebels inside the employer's own space", () => {
    for (const name of systems({
      employer: 'Davion',
      target: 'Rebels',
      typeName: 'Raid',
    })) {
      expect(at(name).factionCodes).toContain('FS');
    }
  });

  it('sends a mercenary employer anywhere its enemy holds', () => {
    const found = systems({
      employer: 'Kell Hounds',
      target: 'Liao',
      typeName: 'Raid',
    });
    for (const name of found) expect(at(name).factionCodes).toContain('CC');
    expect(new Set(found).size).toBeGreaterThan(1);
  });

  it('defends a mercenary employer in a house on its enemy border', () => {
    for (const name of systems({
      employer: 'Kell Hounds',
      target: 'Liao',
      typeName: 'Garrison Duty',
    })) {
      expect(at(name).factionCodes).not.toContain('CC');
      expect(lyTo(name, 'CC')).toBeLessThanOrEqual(60);
    }
  });

  it('gives sides without a shared border the closest pair', () => {
    const found = systems({
      employer: 'Davion',
      target: 'Wolf',
      typeName: 'Raid',
    });
    expect(new Set(found).size).toBe(1);
    expect(at(found[0] as string).factionCodes).toContain('CW');
  });

  it('gives every pair of market sides a system a route reaches', () => {
    const sides = [
      'Davion',
      'Steiner',
      'Liao',
      'Marik',
      'Kurita',
      'Wolf',
      'Jade Falcon',
      'Ghost Bear',
      'Kell Hounds',
      "Wolf's Dragoons",
    ];
    for (const year of [2760, 3025, 3055, 3145]) {
      const when = new Date(`${year}-01-01T00:00:00Z`);
      for (const employer of sides) {
        for (const target of sides.filter((side) => side !== employer)) {
          const name = contractSystem(
            { currentDate: when },
            { employer, target, typeName: 'Raid' },
            0.5,
          );
          const id = starMap().resolveId(name) as string;
          expect(starMap().jumpsBetween('terra', id, 30, when)).toBeDefined();
        }
      }
    }
  });

  it('puts the market offers of Davion against Liao on their border', () => {
    const subject = {
      ...createCampaign('Location', 'davion'),
      currentDate: date,
    };
    const offers = generateAtBContracts(
      subject,
      400,
      0,
      0,
      createSeededRandom(3),
    ).filter(
      ({ employerId, targetId, atbContractType }) =>
        employerId === 'Davion' &&
        targetId === 'Liao' &&
        // These types are fought anywhere in a side's space.
        ![
          'cadre_duty',
          'retainer',
          'riot_duty',
          'security_duty',
          'guerrilla_warfare',
        ].includes(String(atbContractType).toLowerCase()),
    );
    expect(offers.length).toBeGreaterThan(0);
    for (const { systemId } of offers) {
      const codes = at(systemId).factionCodes;
      const other = codes.includes('CC') ? 'FS' : 'CC';
      expect(codes.some((code) => code === 'CC' || code === 'FS')).toBe(true);
      expect(lyTo(systemId, other)).toBeLessThanOrEqual(120);
    }
  });

  // contractSystem relies on this instead of planning a route.
  it('has a route to every system on the map', () => {
    const map = starMap();
    for (const year of [2750, 2800, 2900, 3025, 3060, 3075, 3145]) {
      const when = new Date(`${year}-01-01T00:00:00Z`);
      expect(
        map
          .systemsOn(when)
          .filter(
            ({ id }) => map.jumpsBetween('terra', id, 30, when) === undefined,
          ),
      ).toEqual([]);
    }
  });
});

describe('the sides of a market offer', () => {
  const HOUSES = ['Davion', 'Kurita', 'Liao', 'Marik', 'Steiner'];
  const MERCENARIES = ['Kell Hounds', "Wolf's Dragoons"];

  function company(year: number, home?: string, type?: CampaignType) {
    return {
      ...createCampaign('Sides', 'davion', undefined, type),
      currentDate: new Date(`${year}-01-01T00:00:00Z`),
      currentSystemId: home,
    };
  }

  function offers(year: number, home?: string, type?: CampaignType) {
    const made = generateAtBContracts(
      company(year, home, type),
      300,
      0,
      0,
      createSeededRandom(5),
    );
    return {
      employers: new Set(made.map(({ employerId }) => employerId)),
      targets: new Set(made.map(({ targetId }) => targetId)),
      all: made,
    };
  }

  /** Every enemy `employer` can be sent against on this kind of work. */
  function enemies(
    employer: string,
    year: number,
    type?: AtBContractType,
  ): string[] {
    const subject = company(year);
    return [
      ...new Set(
        Array.from({ length: 200 }, (_, step) =>
          contractTarget(subject, { employer, type }, step / 200),
        ),
      ),
    ].sort();
  }

  it('offers Terra in 3025 the realms around it and no Clan', () => {
    const { employers, targets } = offers(3025);
    for (const name of [...HOUSES, ...MERCENARIES, 'Taurian Concordat']) {
      expect(employers).toContain(name);
    }
    for (const name of [...employers, ...targets]) {
      expect(isClanFaction(name)).toBe(false);
    }
    expect(employers).not.toContain('Independent');
    expect(employers).not.toContain('Pirates');
  });

  it('sends Davion against its enemies and never against its ally', () => {
    const found = enemies('Davion', 3028);
    expect(found).toEqual(expect.arrayContaining(['Liao', 'Kurita']));
    expect(found).not.toContain('Steiner');
    expect(found).not.toContain('Davion');
    expect(enemies('Davion', 3028, AtBContractType.PLANETARY_ASSAULT)).toEqual([
      'Kurita',
      'Liao',
    ]);
  });

  it('sets the two halves of the Commonwealth on each other in 3063', () => {
    expect(enemies('Davion', 3063)).toContain('Steiner');
    expect(enemies('Steiner', 3063)).toContain('Davion');
  });

  it('names pirates, the Bandit Caste and rebels where the work does', () => {
    const hunt = AtBContractType.PIRATE_HUNTING;
    expect(enemies('Davion', 3052, hunt)).toEqual(['Pirates']);
    expect(enemies('Wolf', 3052, hunt)).toEqual(['Bandit Caste']);
    expect(enemies('Davion', 3052, AtBContractType.RIOT_DUTY)).toEqual([
      'Rebels',
    ]);
    expect(enemies('Davion', 3052, AtBContractType.CADRE_DUTY)).toEqual([
      'Pirates',
      'Rebels',
    ]);
  });

  it('offers a mercenary company nothing from a faction that hires none', () => {
    const { employers } = offers(3055, 'strana-mechty');
    expect([...employers].filter(isClanFaction)).toEqual([]);
  });

  it('offers Clan work to a Clan in the homeworlds', () => {
    const { employers } = offers(3055, 'strana-mechty', CampaignType.CLAN);
    expect(employers.size).toBeGreaterThan(1);
    for (const name of employers) expect(isClanFaction(name)).toBe(true);
    expect(employers).toContain('Clan Star Adder');
  });

  it('offers invading Clans at Terra in 3055', () => {
    const { targets } = offers(3055);
    expect([...targets].some(isClanFaction)).toBe(true);
  });

  it('still makes offers where nobody is within reach', () => {
    const { all, employers, targets } = offers(3025, 'deaths-gaze-cluster');
    expect(all).toHaveLength(300);
    expect([...employers, ...targets].every(Boolean)).toBe(true);
    for (const { employerId, targetId } of all) {
      expect(targetId).not.toBe(employerId);
    }
  });

  it('keeps the older names for a campaign without a date of its own', () => {
    const { employers, targets } = offers(2026);
    for (const name of [...employers, ...targets]) {
      expect([
        ...EMPLOYER_FACTIONS,
        'Pirates',
        'Rebels',
        'Bandit Caste',
      ]).toContain(name);
    }
  });

  it('gives the same offers for the same seed', () => {
    const terms = () =>
      offers(3055).all.map(({ employerId, targetId, systemId, endDate }) =>
        [employerId, targetId, systemId, endDate].join('|'),
      );
    expect(terms()).toEqual(terms());
  });
});

it('weighs a world by the people of its whole system', () => {
  const sides: IContractSides = {
    employer: 'Davion',
    target: 'Liao',
    type: AtBContractType.RIOT_DUTY,
  };
  const crowded = at(contractSystem(campaign, sides, 0.5)).id;
  const share = (): number =>
    Array.from({ length: 100 }, (_, index) =>
      at(contractSystem(campaign, sides, index / 100)),
    ).filter(({ id }) => id === crowded).length;
  // Far more people than any main planet has, and only in the system's total.
  const spy = jest
    .spyOn(starMap(), 'systemPopulationOn')
    .mockImplementation((id) => (id === crowded ? 1e300 : 0));
  try {
    expect(share()).toBeGreaterThan(20);
  } finally {
    spy.mockRestore();
  }
});
