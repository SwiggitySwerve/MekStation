/** Which battles record tunnels, and which openings with tunnels are refused. */
import type { ITunnel } from '@/types/battlefield/Tunnel';
import type {
  IGameConfig,
  IGameCreatedPayload,
  IGameEvent,
  IGameUnit,
} from '@/types/gameplay';
import type { IHexTerrain } from '@/types/gameplay/TerrainTypes';

import { readBattleOpening } from '@/lib/events/replay/RecordedBattleOpening';
import { MEKSTATION_TUNNELS } from '@/types/battlefield/Tunnel';
import { GameSide } from '@/types/gameplay';
import { bunkerAt } from '@/types/gameplay/Bunker';
import { isReplayLogAboveReaderMax } from '@/types/gameplay/ReplayFidelityVersion';

import { createGameSession } from '../gameSession';
import { cold } from './sequenced.test-helpers';
import { sequencedConfig, turnUnit } from './sequencedRoster';

const ENDS = [
  { q: -2, r: 0 },
  { q: 3, r: 0 },
] as const;
const TUNNEL: ITunnel = {
  id: 'north',
  name: 'Tunnel North',
  size: 'hatch',
  entrances: ENDS,
};
const GROUND: readonly IHexTerrain[] = ENDS.map(({ q, r }) => ({
  coordinate: { q, r },
  elevation: 0,
  features: [bunkerAt(q, r)],
}));
const ON: IGameConfig = {
  ...sequencedConfig(5),
  optionalRules: [MEKSTATION_TUNNELS],
};
const TWO_SIDES = [turnUnit('p1'), turnUnit('o1')];

const battle = ({
  config = ON,
  tunnels = [TUNNEL],
  units = TWO_SIDES,
  hexTerrain = GROUND,
  sequencedTurns = true,
}: {
  config?: IGameConfig;
  tunnels?: readonly ITunnel[];
  units?: readonly IGameUnit[];
  hexTerrain?: readonly IHexTerrain[];
  sequencedTurns?: boolean;
} = {}) =>
  createGameSession(config, units, {
    id: 'tunnels',
    sequencedTurns,
    hexTerrain,
    tunnels,
  });
const openingOf = ({ events }: { readonly events: readonly IGameEvent[] }) =>
  events[0]!.payload as IGameCreatedPayload;

it.each([
  [true, 'alternating'],
  [false, 'six-phase'],
] as const)(
  'records the tunnels under version 5 (alternating %s)',
  (sequencedTurns, turnSequence) => {
    const session = battle({ sequencedTurns });
    expect(openingOf(session)).toMatchObject({
      replayFidelityVersion: 5,
      turnSequence,
      tunnels: [TUNNEL],
    });
    expect(openingOf(cold(session)).tunnels).toEqual([TUNNEL]);
    expect(isReplayLogAboveReaderMax(session.events, 4)).toBe(true);
  },
);

it.each([
  [true, 4],
  [false, 3],
] as const)(
  'records a battle without tunnels as before (alternating %s)',
  (sequencedTurns, version) => {
    const plain = sequencedConfig(5);
    const text = (opening: Parameters<typeof battle>[0]) =>
      JSON.stringify(openingOf(battle({ sequencedTurns, ...opening })));
    const usual = text({ config: plain, tunnels: [] });
    expect(usual).toContain(`"replayFidelityVersion":${version}`);
    // A map with tunnels while the rule is off, and the rule without tunnels.
    expect(text({ config: plain })).toBe(usual);
    expect(text({ tunnels: [] })).toBe(
      usual.replace(
        '"optionalRules":[]',
        `"optionalRules":["${MEKSTATION_TUNNELS}"]`,
      ),
    );
  },
);

it.each([
  [
    'a third side',
    { units: [...TWO_SIDES, turnUnit('x1', { side: GameSide.Third })] },
    'two sides',
  ],
  ['one entrance', { tunnels: [{ ...TUNNEL, entrances: [ENDS[0]] }] }, '2'],
  [
    'an entrance that is no bunker',
    { hexTerrain: GROUND.slice(1) },
    'no bunker',
  ],
  [
    'one entrance in two tunnels',
    { tunnels: [TUNNEL, { ...TUNNEL, id: 'south' }] },
    'only once',
  ],
  [
    'two tunnels of one id',
    {
      tunnels: [TUNNEL, TUNNEL],
    },
    'only once',
  ],
])('refuses %s', (_label, opening, reason) => {
  expect(() => battle(opening)).toThrow(reason);
});

it('refuses tunnels in a battle whose rule is off', () => {
  const { config, ...opening } = openingOf(battle());
  expect(() =>
    readBattleOpening({
      ...opening,
      config: { ...config, optionalRules: [] },
    }),
  ).toThrow('rule');
});

it.each([3, 4] as const)('refuses tunnels stamped %i', (version) => {
  const payload = openingOf(
    battle({ tunnels: [], sequencedTurns: version === 4 }),
  );
  expect(payload.replayFidelityVersion).toBe(version);
  expect(() => readBattleOpening({ ...payload, tunnels: [TUNNEL] })).toThrow(
    'tunnels',
  );
});

it.each([undefined, 1, 2] as const)(
  'refuses tunnels in an old opening stamped %s',
  (replayFidelityVersion) => {
    expect(() =>
      readBattleOpening({
        ...(replayFidelityVersion && { replayFidelityVersion }),
        config: sequencedConfig(5),
        units: TWO_SIDES,
        tunnels: [TUNNEL],
      }),
    ).toThrow('tunnels');
  },
);
