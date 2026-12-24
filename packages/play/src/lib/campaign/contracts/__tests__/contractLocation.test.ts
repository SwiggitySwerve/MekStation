import { loadStarMap, starMap } from '@/lib/starmap/starMap';
import { createCampaign } from '@/types/campaign/Campaign';
import { AtBContractType } from '@/types/campaign/contracts/contractTypes';

import { generateAtBContracts } from '../../contractMarket';
import { createSeededRandom } from '../../events/eventProbability';
import { contractSystem, type IContractSides } from '../contractLocation';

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

describe('contractSystem', () => {
  beforeAll(async () => {
    await loadStarMap();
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

  it('refreshes a market the same way twice', () => {
    const subject = {
      ...createCampaign('Location', 'davion'),
      currentDate: date,
    };
    const draws = (): { offers: string[]; count: number } => {
      const random = createSeededRandom(7);
      let count = 0;
      const offers = generateAtBContracts(subject, 5, 0, 0, () => {
        count += 1;
        return random();
      }).map(({ employerId, targetId, systemId, endDate }) =>
        [employerId, targetId, systemId, endDate].join('|'),
      );
      return { offers, count };
    };
    expect(draws()).toEqual(draws());
  });
});

describe('the sides of a market offer', () => {
  beforeAll(async () => {
    await loadStarMap();
  });

  const CLANS = ['Wolf', 'Jade Falcon', 'Ghost Bear'];
  const MERCENARIES = ['Kell Hounds', "Wolf's Dragoons"];

  function offers(year: number, home?: string) {
    const subject = {
      ...createCampaign('Sides', 'davion'),
      currentDate: new Date(`${year}-01-01T00:00:00Z`),
      currentSystemId: home,
    };
    const made = generateAtBContracts(
      subject,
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

  it('offers Terra in 3025 only the Great Houses and mercenary employers', () => {
    const { employers, targets } = offers(3025);
    const houses = ['Davion', 'Kurita', 'Liao', 'Marik', 'Steiner'];
    expect([...targets].sort()).toEqual(houses);
    expect([...employers].sort()).toEqual([...houses, ...MERCENARIES].sort());
  });

  it('offers Clan work to a company in the Clan homeworlds', () => {
    const { employers, targets } = offers(3055, 'strana-mechty');
    expect([...employers].sort()).toEqual([...CLANS].sort());
    expect([...targets].sort()).toEqual([...CLANS].sort());
    // No Clan is met before the invasion, wherever the company is.
    const { employers: before } = offers(3025, 'strana-mechty');
    expect(CLANS.some((clan) => before.has(clan))).toBe(false);
  });

  it('offers invading Clans at Terra in 3055', () => {
    const { targets } = offers(3055);
    expect(CLANS.some((clan) => targets.has(clan))).toBe(true);
  });

  it('offers the nearest side when none is within reach', () => {
    const { all, employers, targets } = offers(3025, 'deaths-gaze-cluster');
    expect(all).toHaveLength(300);
    expect([...employers, ...targets].every(Boolean)).toBe(true);
    expect(
      [...employers].filter((name) => !MERCENARIES.includes(name)),
    ).toHaveLength(1);
    for (const { employerId, targetId } of all) {
      expect(targetId).not.toBe(employerId);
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
