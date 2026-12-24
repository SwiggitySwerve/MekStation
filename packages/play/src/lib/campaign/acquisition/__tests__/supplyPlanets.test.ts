import type { ICampaign } from '@/types/campaign/Campaign';

import { loadStarMap, starMap } from '@/lib/starmap/starMap';
import {
  createCampaign,
  createDefaultCampaignOptions,
} from '@/types/campaign/Campaign';
import { CampaignType } from '@/types/campaign/CampaignType';

import { IMPOSSIBLE, acquisitionModifiers } from '../planetaryModifiers';
import { supplyPlanets } from '../supplyPlanets';

const PART = 'medium-laser';
const DATE = new Date('3025-01-01T00:00:00.000Z');

function force(
  options: Partial<ICampaign['options']> = {},
  currentSystemId = 'terra',
  campaignType = CampaignType.MERCENARY,
  date = DATE,
): ICampaign {
  return {
    ...createCampaign(
      'Company',
      'mercenary',
      {
        ...createDefaultCampaignOptions(),
        planetAffectsParts: true,
        noClanTradeWithOthers: false,
        ...options,
      },
      campaignType,
      date,
    ),
    currentSystemId,
  };
}

const ids = (campaign: ICampaign) =>
  supplyPlanets(campaign).map(({ systemId }) => systemId);
const impossible = (campaign: ICampaign) =>
  supplyPlanets(campaign)[0]!
    .modifiers(PART)
    .some(({ value }) => value >= IMPOSSIBLE);

beforeAll(loadStarMap);

describe('which planets a force can order from', () => {
  it('lists only its own planet, with the same modifiers, when no search radius is set', () => {
    for (const partSearchJumps of [undefined, 0]) {
      const campaign = force({ partSearchJumps });
      expect(ids(campaign)).toEqual(['terra']);
      expect(supplyPlanets(campaign)[0]!.modifiers(PART)).toEqual(
        acquisitionModifiers(campaign, PART),
      );
    }
  });

  it('adds the living systems within one jump of Terra, quickest to the jump point first', () => {
    const found = supplyPlanets(force({ partSearchJumps: 1 }));
    expect(found.slice(0, 5).map(({ systemId }) => systemId)).toEqual([
      'terra',
      'carver-v-liberty-3063',
      'saffel',
      'asta',
      'epsilon-eridani',
    ]);
    // 23 systems lie within 30 light years; 3 of them are abandoned.
    expect(found).toHaveLength(21);
    expect(found.slice(1).every(({ jumps }) => jumps === 1)).toBe(true);
  });

  it('lists every one-jump system before the two-jump ones and leaves dead ones out', () => {
    const found = supplyPlanets(force({ partSearchJumps: 2 }));
    const jumps = found.map((planet) => planet.jumps);
    expect(jumps).toEqual([...jumps].sort((a, b) => a - b));
    expect(jumps.filter((count) => count === 1)).toHaveLength(20);
    expect(jumps.at(-1)).toBe(2);
    const listed = found.map(({ systemId }) => systemId);
    // Abandoned (Killbourn, Lockdale) and held but empty (Brownsville).
    for (const dead of ['killbourn', 'lockdale', 'brownsville'])
      expect(listed).not.toContain(dead);
  });

  it('keeps its own planet first when nobody lives there', () => {
    expect(ids(force({ partSearchJumps: 1 }, 'killbourn'))[0]).toBe(
      'killbourn',
    );
  });
});

describe('trade between Clans and others', () => {
  const invasion = new Date('3050-08-01T00:00:00.000Z');
  const at = (
    system: string,
    type: CampaignType,
    noClanTradeWithOthers = true,
  ) => force({ noClanTradeWithOthers }, system, type, invasion);

  it('gives a Clan force nothing where no Clan holds the planet', () => {
    expect(impossible(at('terra', CampaignType.CLAN))).toBe(true);
    expect(impossible(at('albiero', CampaignType.CLAN))).toBe(false);
  });

  it('gives any other force nothing where only Clans hold the planet', () => {
    expect(impossible(at('albiero', CampaignType.MERCENARY))).toBe(true);
    expect(impossible(at('terra', CampaignType.MERCENARY))).toBe(false);
  });

  it('changes nothing while the option is off', () => {
    expect(impossible(at('albiero', CampaignType.MERCENARY, false))).toBe(
      false,
    );
    expect(impossible(at('terra', CampaignType.CLAN, false))).toBe(false);
  });
});

describe('how long a part takes to send', () => {
  const sirius = (unit: 'month' | 'week' | 'day' | undefined) =>
    supplyPlanets(
      force({ partSearchJumps: 1, acquisitionTransitUnit: unit }),
    ).find(({ systemId }) => systemId === 'sirius')!;
  const ones = () => 0;
  const sixes = () => 0.999;

  // To the jump point: 10 days from Terra (G2), 48 from Sirius (A1).
  it.each([
    ['month', 58 + 30 + 28, 58 + 30 + 28 * 6],
    ['week', 58 + 7 + 8, 58 + 7 + 8 * 6],
    ['day', 58 + 2, 58 + 2 * 6],
  ] as const)('one jump in the %s unit', (unit, least, most) => {
    expect(sirius(unit).deliveryDays(ones)).toBe(least);
    expect(sirius(unit).deliveryDays(sixes)).toBe(most);
  });

  it('adds a week of recharge for the second jump', () => {
    const far = supplyPlanets(
      force({ partSearchJumps: 2, acquisitionTransitUnit: 'day' }),
    ).find(({ jumps }) => jumps === 2)!;
    const toPoint = Math.ceil(starMap().daysToJumpPoint(far.systemId)!);
    expect(far.deliveryDays(ones)).toBe(7 + 10 + toPoint + 3);
  });

  it('has no way to a jump point to add on its own planet', () => {
    expect(supplyPlanets(force())[0]!.deliveryDays(ones)).toBe(30 + 14);
  });
});
