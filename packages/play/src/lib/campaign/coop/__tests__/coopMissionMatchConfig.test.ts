/**
 * A started match's stored settings turn back into encounter settings that
 * create the same match again.
 */
import {
  coopMissionEncounterSettings,
  coopMissionMatchConfig,
  type ICoopMissionMatchConfig,
} from '@/lib/campaign/coop/coopMissionMatchConfig';
import {
  EncounterStatus,
  TerrainPreset,
  VictoryConditionType,
  type IEncounter,
} from '@/types/encounter';

/** What the reloaded page holds: every setting differs from the match's. */
const PAGE: IEncounter = {
  id: 'enc-page',
  name: 'Page encounter',
  status: EncounterStatus.Ready,
  mapConfig: {
    radius: 5,
    terrain: TerrainPreset.Clear,
    playerDeploymentZone: 'south',
    opponentDeploymentZone: 'north',
    conditions: { gravity: 0.5 } as IEncounter['mapConfig']['conditions'],
    minefields: {
      density: 9,
    } as unknown as IEncounter['mapConfig']['minefields'],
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

const PLAIN: ICoopMissionMatchConfig = {
  mapRadius: 8,
  turnLimit: 20,
  optionalRules: [],
};

it.each<[string, ICoopMissionMatchConfig]>([
  ['neither objective nor conditions', PLAIN],
  ['a cripple objective', { ...PLAIN, crippleThreshold: 40 }],
  ['a forced retreat', { ...PLAIN, forceRetreat: true }],
  [
    'environmental conditions',
    {
      ...PLAIN,
      environmentalConditions: {
        gravity: 0.8,
      } as ICoopMissionMatchConfig['environmentalConditions'],
    },
  ],
  [
    'minefields',
    {
      ...PLAIN,
      minefields: {
        density: 2,
      } as unknown as ICoopMissionMatchConfig['minefields'],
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
