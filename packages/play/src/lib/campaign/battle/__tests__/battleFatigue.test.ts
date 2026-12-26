import type { IAdaptedUnit } from '@/engine/types';
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';
import type { IGameUnit } from '@/types/gameplay';

import { CampaignType } from '@/types/campaign/CampaignType';
import { GameSide } from '@/types/gameplay';

import { toughnessScore } from '../../personnel/toughness';
import { withCampaignConditions } from '../battleCondition';

const design = (id: string, crewSlots?: number) =>
  ({
    id,
    armor: {},
    structure: {},
    ammoConstruction: [],
    ...(crewSlots && { crewSlots }),
  }) as unknown as IAdaptedUnit;

const unit = (id: string, side: GameSide, pilotRef: string) =>
  ({ id, side, pilotRef, name: id, gunnery: 4, piloting: 5 }) as IGameUnit;

const prepared = {
  gameUnits: [
    unit('player-1', GameSide.Player, 'tired'),
    unit('player-2', GameSide.Player, 'rested'),
    unit('opponent-1', GameSide.Opponent, 'enemy'),
  ],
  playerAdapted: [design('player-1', 2), design('player-2')],
  opponentAdapted: [design('opponent-1')],
  unitManifest: {
    'player-1': { rosterUnitId: 'roster-1' },
    'player-2': { rosterUnitId: 'roster-2' },
  },
};

// Gunnery 3 and piloting 4 make a veteran, who feels 1 point less.
const roster = [
  {
    pilotId: 'tired',
    fatigue: 11,
    wounds: 0,
    statblockData: { gunnery: 3, piloting: 4 },
  },
  { pilotId: 'rested', wounds: 0 },
] as unknown as ICampaignRosterEntry[];

const launch = (useFatigue: boolean | undefined) =>
  withCampaignConditions(prepared, undefined, roster, {
    campaign: {
      options: { useFatigue },
      factionId: 'davion',
      campaignType: CampaignType.MERCENARY,
    } as never,
    crew: [],
  }).map((built) => built.crewFatigue);

it("sends the campaign's own people out with their Toughness, and no enemy", () => {
  const ids = Array.from({ length: 400 }, (_, index) => `p${index}`);
  const options = { useToughness: true } as never;
  const own = (rngSeed: number) => ({ id: 'tough', rngSeed, options });
  const find = (score: number) =>
    ids.find((id) => toughnessScore(own(1), id) === score)!;
  const [tough, weak] = [find(1), find(-1)];
  const launched = (useToughness: boolean) =>
    withCampaignConditions(
      {
        ...prepared,
        gameUnits: [
          unit('player-1', GameSide.Player, tough),
          unit('player-2', GameSide.Player, weak),
          unit('opponent-1', GameSide.Opponent, tough),
        ],
      },
      undefined,
      [tough, weak].map((pilotId) => ({
        pilotId,
        wounds: 0,
      })) as unknown as ICampaignRosterEntry[],
      {
        campaign: { ...own(1), options: { useToughness } } as never,
        crew: [],
      },
    ).map((built) => built.pilotToughness);
  expect(launched(true)).toEqual([1, -1, undefined]);
  expect(launched(false)).toEqual([undefined, undefined, undefined]);
});

describe('campaign fatigue at launch', () => {
  it('gives every unit of the battle its crew effective fatigue', () => {
    expect(launch(true)).toEqual([
      { points: 10, slots: 2 },
      { points: 0 },
      { points: 0 },
    ]);
  });

  it('marks a unit that arrives late, whose rounds count from then', () => {
    const [late, first] = withCampaignConditions(
      {
        ...prepared,
        gameUnits: prepared.gameUnits.map((one) =>
          one.id === 'player-1' ? { ...one, arrivesOnTurn: 4 } : one,
        ),
      },
      undefined,
      roster,
      {
        campaign: {
          options: { useFatigue: true },
          factionId: 'davion',
          campaignType: CampaignType.MERCENARY,
        } as never,
        crew: [],
      },
    );
    expect(late.crewFatigue).toEqual({
      points: 10,
      slots: 2,
      fromArrival: true,
    });
    expect(first.crewFatigue).toEqual({ points: 0 });
  });

  it('records nothing with the option off or absent', () => {
    for (const option of [false, undefined]) {
      expect(launch(option)).toEqual([undefined, undefined, undefined]);
    }
  });
});

describe("a 'Mech with several seats at launch", () => {
  const skilled = (pilotId: string, gunnery: number, piloting: number) =>
    ({
      pilotId,
      status: 'active',
      wounds: 0,
      statblockData: { gunnery, piloting },
    }) as never;
  const people = [skilled('tired', 5, 2), skilled('gunner', 1, 7)];
  const launched = (crewIds?: string[]) =>
    withCampaignConditions(
      prepared,
      undefined,
      people,
      {
        campaign: {
          options: {},
          unitMaxStates: { 'roster-1': { mechCrew: 'SUPERHEAVY_TRIPOD' } },
        } as never,
        crew: [],
      },
      [{ unitId: 'roster-1', pilotId: 'tired', crewIds }] as never,
    );

  it("carries each seat's skills, an empty one the pilot's", () => {
    const [tripod, other] = launched(['gunner']);
    expect(tripod?.crewSkills).toEqual([
      { gunnery: 5, piloting: 2 },
      { gunnery: 1, piloting: 7 },
      { gunnery: 5, piloting: 2 },
    ]);
    expect(other).not.toHaveProperty('crewSkills');
  });

  it('carries nothing new while only the pilot is named', () => {
    for (const unit of launched())
      expect(unit).not.toHaveProperty('crewSkills');
  });
});
