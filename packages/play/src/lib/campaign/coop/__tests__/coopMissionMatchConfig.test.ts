/**
 * A started match's stored settings turn back into encounter settings that
 * create the same match again.
 */
import {
  coopMissionEncounterSettings,
  coopMissionMatchConfig,
  customMissionObjective,
  type ICoopMissionMatchConfig,
} from '@/lib/campaign/coop/coopMissionMatchConfig';
import {
  EncounterStatus,
  TerrainPreset,
  VictoryConditionType,
  type IEncounter,
} from '@/types/encounter';
import { createEnvironmentalConditions } from '@/utils/gameplay/environmentalModifiers';
import { MINEFIELD_CHOICES } from '@/utils/gameplay/minefields/minefieldSetting';
import { SANDBOX_ONLY } from '@/utils/gameplay/rectangleDoors';

/** What the reloaded page holds: every setting differs from the match's. */
const PAGE: IEncounter = {
  id: 'enc-page',
  name: 'Page encounter',
  status: EncounterStatus.Ready,
  mapConfig: {
    radius: 5,
    terrain: TerrainPreset.Urban,
    mapNumber: 3,
    playerDeploymentZone: 'south',
    opponentDeploymentZone: 'north',
    conditions: createEnvironmentalConditions({ gravity: 0.5 }),
    minefields: MINEFIELD_CHOICES[0].setting,
  },
  victoryConditions: [
    { type: VictoryConditionType.Cripple, threshold: 10 },
    { type: VictoryConditionType.Retreat },
    { type: VictoryConditionType.TurnLimit, turnLimit: 3 },
  ],
  optionalRules: ['page-rule'],
  createdAt: '2026-12-24T00:00:00.000Z',
  updatedAt: '2026-12-24T00:00:00.000Z',
};

it('shows the same custom objective that the match uses, even without a description', () => {
  expect(customMissionObjective(PAGE.victoryConditions)).toBeUndefined();
  expect(coopMissionMatchConfig(PAGE)).not.toHaveProperty('customObjective');
  for (const description of ['', 'Hold the bridge.']) {
    const objective = { type: VictoryConditionType.Custom, description };
    const victoryConditions = [...PAGE.victoryConditions, objective];
    expect(customMissionObjective(victoryConditions)).toEqual(objective);
    expect(
      coopMissionMatchConfig({ ...PAGE, victoryConditions }).customObjective,
    ).toBe(description);
  }
});

const PLAIN: ICoopMissionMatchConfig = {
  mapRadius: 8,
  turnLimit: 20,
  optionalRules: [],
};

it.each<[string, ICoopMissionMatchConfig]>([
  ['neither objective nor conditions', PLAIN],
  ['a terrain preset', { ...PLAIN, terrain: TerrainPreset.Rough }],
  [
    'another map of a terrain',
    { ...PLAIN, terrain: TerrainPreset.Rough, mapNumber: 7 },
  ],
  [
    'a loaded board',
    {
      ...PLAIN,
      board: {
        name: 'Hill',
        radius: 8,
        width: 17,
        height: 17,
        hexesOutside: 0,
        hexes: [{ coordinate: { q: 0, r: 0 }, elevation: 2, features: [] }],
        leftOut: [],
        simplified: [],
      },
    },
  ],
  ['a cripple objective', { ...PLAIN, crippleThreshold: 40 }],
  ['a forced retreat', { ...PLAIN, forceRetreat: true }],
  ['a custom objective', { ...PLAIN, customObjective: 'Hold the gate.' }],
  ['an empty custom objective', { ...PLAIN, customObjective: '' }],
  [
    'a mission',
    { ...PLAIN, mission: { kind: 'breakthrough', attacker: 'opponent' } },
  ],
  [
    'a mission and an empty custom objective',
    {
      ...PLAIN,
      mission: { kind: 'base', attacker: 'player' },
      customObjective: '',
      turnLimit: 15,
    },
  ],
  [
    'environmental conditions',
    {
      ...PLAIN,
      environmentalConditions: createEnvironmentalConditions({ gravity: 0.8 }),
    },
  ],
  [
    'minefields',
    {
      ...PLAIN,
      minefields: MINEFIELD_CHOICES[1].setting,
    },
  ],
  [
    'another turn limit and a rule',
    { ...PLAIN, turnLimit: 12, optionalRules: ['r'] },
  ],
])('creates the same match from a config with %s', (_name, config) => {
  expect(
    coopMissionMatchConfig(coopMissionEncounterSettings(config, PAGE)),
  ).toEqual(config);
});

it('gives no settings for an encounter whose stored board cannot be used', () => {
  const boardError = 'The board cannot be used (test).';
  expect(() =>
    coopMissionMatchConfig({
      ...PAGE,
      mapConfig: { ...PAGE.mapConfig, boardError },
    }),
  ).toThrow(boardError);
});

it.each([
  ['Long', { radius: 19, halfWidth: 11 }],
  ['Wide', { radius: 10, halfWidth: 20 }],
  ['Great Long', { radius: 23, halfWidth: 16 }],
  ['Great Wide', { radius: 12, halfWidth: 30 }],
])('gives no settings for an encounter on %s', (name, size) => {
  const board = {
    name,
    ...size,
    width: 2 * size.halfWidth + 1,
    height: 2 * size.radius + 1,
    hexesOutside: 0,
    hexes: [],
    leftOut: [],
    simplified: [],
  };
  expect(() =>
    coopMissionMatchConfig({
      ...PAGE,
      mapConfig: { ...PAGE.mapConfig, radius: size.radius, board },
    }),
  ).toThrow(SANDBOX_ONLY);
});
