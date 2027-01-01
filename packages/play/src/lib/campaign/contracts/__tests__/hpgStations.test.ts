/** What HPG stations do to a new offer, with the option `hpgStations`. */
import type { IHpgStation, IStarMap } from '@/lib/starmap/starMap';
import type { TechRating } from '@/types/starmap/StarSystem';

import { loadStarMap, starMap } from '@/lib/starmap/starMap';
import {
  createCampaign,
  createDefaultCampaignOptions,
} from '@/types/campaign/Campaign';
import { CampaignPreset } from '@/types/campaign/CampaignPreset';
import { CampaignType } from '@/types/campaign/CampaignType';
import { AtBContractType } from '@/types/campaign/contracts/contractTypes';
import { CAMPAIGN_OPTION_SECTIONS } from '@/types/campaign/options/campaignOptionSectionList';
import { ECONOMY_OPTIONS } from '@/types/campaign/options/economyOptions';
import { HPG_CLASSES, type HpgClass } from '@/types/starmap/StarSystem';

import { generateAtBContracts } from '../../contractMarket';
import { createSeededRandom } from '../../events/eventProbability';
import { applyPreset } from '../../presetService';
import { contractSystem, type IContractSides } from '../contractLocation';
import { contractEnemyEquipment, contractEnemySkill } from '../enemySkill';

const on = (date: string): Date => new Date(`${date}T00:00:00.000Z`);
const sides: IContractSides = {
  employer: 'Davion',
  target: 'Liao',
  type: AtBContractType.RIOT_DUTY,
};

const station = (hpgClass: HpgClass): IHpgStation => ({
  hpgClass,
  published: true,
});

beforeAll(loadStarMap);
afterEach(() => jest.restoreAllMocks());

const spy = <K extends keyof IStarMap>(name: K) =>
  jest.spyOn(starMap() as never, name as never) as unknown as jest.SpyInstance;

describe('the weight of a world', () => {
  const date = on('3025-01-01');
  const pick = (roll: number, hpgStations?: boolean): string =>
    contractSystem(
      { currentDate: date, options: { hpgStations } },
      sides,
      roll,
    );

  // Nobody lives anywhere, so every candidate weighs 1.
  function candidates(): string[] {
    spy('systemPopulationOn').mockReturnValue(0);
    return [
      ...new Set(
        Array.from({ length: 5000 }, (_, i) => pick((i + 0.5) / 5000)),
      ),
    ];
  }

  /** How often each candidate is picked over `total` evenly spread rolls. */
  function picks(total: number, hpgStations?: boolean): Map<string, number> {
    const counts = new Map<string, number>();
    for (let i = 0; i < total; i++) {
      const name = pick((i + 0.5) / total, hpgStations);
      counts.set(name, (counts.get(name) ?? 0) + 1);
    }
    return counts;
  }

  /** The first candidate has the station, every other none. */
  function only(chosen: string, its: IHpgStation): void {
    const id = starMap().resolveId(chosen);
    spy('hpgOn').mockImplementation((asked: string) =>
      asked === id ? its : station('none'),
    );
  }

  it.each([
    ['A', 4],
    ['B', 4],
    ['C', 1],
    ['D', 1],
    ['none', 1],
  ] as const)(
    'gives a system with a %s station a weight of %i',
    (its, weight) => {
      const found = candidates();
      expect(found.length).toBeGreaterThan(3);
      const chosen = found[1] as string;
      only(chosen, station(its));
      const counts = picks(found.length - 1 + weight, true);
      expect(counts.get(chosen)).toBe(weight);
      expect(counts.size).toBe(found.length);
      expect([...counts.values()].filter((n) => n === 1)).toHaveLength(
        found.length - (weight === 1 ? 0 : 1),
      );
    },
  );

  it('counts no station while the option is off or absent', () => {
    const found = candidates();
    only(found[1] as string, station('A'));
    for (const option of [false, undefined]) {
      expect(picks(found.length, option).get(found[1] as string)).toBe(1);
    }
  });

  it('counts no station on work that draws every world alike', () => {
    spy('hpgOn').mockImplementation(() => {
      throw new Error('not read');
    });
    expect(() =>
      contractSystem(
        { currentDate: date, options: { hpgStations: true } },
        { ...sides, type: AtBContractType.OBJECTIVE_RAID },
        0.5,
      ),
    ).not.toThrow();
  });

  it('weighs a world less from the day its station goes dark', () => {
    // People and industry aside, only the stations tell worlds apart.
    spy('systemPopulationOn').mockReturnValue(0);
    spy('planetOn').mockReturnValue({});
    const share = (day: string): number => {
      let hits = 0;
      for (let i = 0; i < 3000; i++) {
        const name = contractSystem(
          { currentDate: on(day), options: { hpgStations: true } },
          {
            employer: 'Kell Hounds',
            target: 'Republic of the Sphere',
            type: AtBContractType.ESPIONAGE,
          },
          (i + 0.5) / 3000,
        );
        if (name === 'Terra') hits++;
      }
      return hits / 3000;
    };
    expect(share('3132-08-07')).toBeGreaterThan(0);
    expect(share('3132-08-06')).toBeGreaterThan(share('3132-08-07'));
  });
});

describe('the worth of a world to the enemy', () => {
  const RATINGS: readonly TechRating[] = ['F', 'D', 'C', 'B', 'A'];
  const date = on('3055-06-01');

  /** A world whose ratings are worth `base` points and that nobody lives on. */
  function world(base: number, its: HpgClass): void {
    const points = [0, 1, 2].map((i) => Math.max(0, Math.min(4, base - 4 * i)));
    const [tech, industry, output] = points.map((p) => RATINGS[p]);
    spy('planetOn').mockReturnValue({
      ratings: { tech, industry, output },
    });
    spy('hpgOn').mockReturnValue(station(its));
  }

  // Davion's recon raid scores 5 before the world, and 8 is one rating more:
  // that takes a world of 12 points.
  const offer = {
    employer: 'Davion',
    target: 'Liao',
    system: 'no-such-system',
    type: AtBContractType.RECON_RAID,
  };
  function threshold(its: HpgClass, hpgStations?: boolean) {
    const found = { skill: -1, equipment: -1 };
    for (let base = 12; base >= 0; base--) {
      world(base, its);
      const rated = { ...offer, hpgStations };
      if (contractEnemyEquipment(date, rated) === 3) found.equipment = base;
      if (contractEnemySkill(date, rated) === 3) found.skill = base;
    }
    return found;
  }

  it.each([
    ['A', 4],
    ['B', 3],
    ['C', 2],
    ['D', 1],
    ['none', 0],
  ] as const)('counts a %s station as %i points', (its, points) => {
    expect(threshold(its, true)).toEqual({
      skill: 12 - points,
      equipment: 12 - points,
    });
  });

  it('counts no station while the option is off or absent', () => {
    for (const option of [false, undefined]) {
      expect(threshold('A', option)).toEqual({ skill: 12, equipment: 12 });
    }
  });
});

/**
 * System, enemy skill and equipment of 24 offers of seed 11 on 1 January 3025,
 * recorded by running the commit before the option (d5bfa239e6).
 */
const WITHOUT_STATIONS = [
  'Imbros III|0|0',
  'Morningside|0|0',
  'Elektrougli|0|0',
  'Blue Diamond|1|0',
  'Wheel|0|0',
  "Althea's Choice|1|0",
  'Campbelton|1|0',
  'Nova Roma|2|1',
  "Devil's Rock|1|1",
  'Osmus Saar|2|1',
  'Bacum|0|0',
  'Skye|0|0',
  'Point Barrow|0|0',
  'Talitha|0|0',
  'Volders|1|0',
  'Kaus Borealis|0|0',
  'Basalt|1|1',
  'Renown|1|1',
  'Yunnah|0|0',
  'Egress|0|0',
  'Kawich|0|0',
  'Ellengurg|0|0',
  'Eaton|0|0',
  'Velhas|0|0',
];

describe('the option HPG Stations', () => {
  const offers = (day: string, hpgStations?: boolean, count = 200) => {
    const base = createCampaign('Stations', 'davion');
    return generateAtBContracts(
      {
        ...base,
        id: 'stations',
        currentDate: on(day),
        options: { ...base.options, hpgStations },
      },
      count,
      0,
      0,
      createSeededRandom(11),
      (index) => `offer-${index}`,
    ).map(({ systemId, enemySkill, enemyEquipment }) =>
      [systemId, enemySkill, enemyEquipment].join('|'),
    );
  };

  it.each([false, undefined])(
    'keeps the offers of before it while it is %s',
    (hpgStations) => {
      expect(offers('3025-01-01', hpgStations, 24)).toEqual(WITHOUT_STATIONS);
    },
  );

  it('rates other enemies in those offers while it is on', () => {
    const rated = (rows: readonly string[]) =>
      rows.map((row) => row.slice(row.indexOf('|')));
    expect(rated(offers('3025-01-01', true, 24))).not.toEqual(
      rated(WITHOUT_STATIONS),
    );
  });

  // Albiero's station is all that changes on it between the two days.
  it('rates a world by the station of the day', () => {
    const offer = {
      employer: 'Davion',
      target: 'Liao',
      system: 'albiero',
      type: AtBContractType.RECON_RAID,
    };
    const rate = (day: string, hpgStations: boolean) => [
      contractEnemySkill(on(day), { ...offer, hpgStations }),
      contractEnemyEquipment(on(day), { ...offer, hpgStations }),
    ];
    expect(rate('3132-08-06', true)).toEqual([3, 3]);
    expect(rate('3132-08-07', true)).toEqual([2, 2]);
    expect(rate('3132-08-06', false)).toEqual(rate('3132-08-07', false));
  });

  it('moves the market’s systems and enemies, and the same way twice', () => {
    const off = offers('3025-01-01', false);
    const stations = offers('3025-01-01', true);
    expect(stations).toEqual(offers('3025-01-01', true));
    const differs = (column: number) =>
      stations.some(
        (row, i) => row.split('|')[column] !== off[i]?.split('|')[column],
      );
    expect([differs(0), differs(1), differs(2)]).toEqual([true, true, true]);
  });

  it('is on for a new campaign and off where a save has none', () => {
    for (const preset of Object.values(CampaignPreset)) {
      expect(applyPreset(preset, CampaignType.MERCENARY).hpgStations).toBe(
        true,
      );
    }
    expect(createDefaultCampaignOptions().hpgStations).toBeUndefined();
    expect(ECONOMY_OPTIONS.hpgStations).toMatchObject({
      label: 'HPG Stations',
      description:
        'Worlds with a class A or B interstellar radio station draw more important work. The better the class, the tougher the enemies.',
      defaultValue: false,
    });
    const contracts = CAMPAIGN_OPTION_SECTIONS.find(
      ({ title }) => title === 'Contracts',
    );
    expect(
      contracts?.options.find(({ key }) => key === 'hpgStations'),
    ).toMatchObject({ whenAbsent: false });
  });

  it('rates the enemy of each offer with the stations', () => {
    const date = on('3025-01-01');
    const base = createCampaign('Stations', 'davion');
    const made = generateAtBContracts(
      {
        ...base,
        currentDate: date,
        options: { ...base.options, hpgStations: true },
      },
      200,
      0,
      0,
      createSeededRandom(11),
    );
    let moved = 0;
    for (const offer of made) {
      const rated = {
        employer: offer.employerId as string,
        target: offer.targetId,
        system: offer.systemId,
        type: offer.atbContractType as AtBContractType,
      };
      const withStations = { ...rated, hpgStations: true };
      expect([offer.enemySkill, offer.enemyEquipment]).toEqual([
        contractEnemySkill(date, withStations),
        contractEnemyEquipment(date, withStations),
      ]);
      if (offer.enemyEquipment !== contractEnemyEquipment(date, rated)) moved++;
    }
    expect(moved).toBeGreaterThan(0);
  });
});
