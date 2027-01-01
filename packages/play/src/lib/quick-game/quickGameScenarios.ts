/**
 * The scenario types of a Quick Game. This table is the one owner of what a
 * setup choice means: its name, the scenario it asks the generator for, the
 * battle mission it records and how the screen says it is won. The ids are
 * stored in saved setups.
 */
import type { Landform } from '@/types/battlefield/SiteProfile';
import type {
  IQuickGameInstance,
  IQuickGameScenarioConfig,
} from '@/types/quickgame';
import type {
  EncounterMission,
  IBattleMissionSetting,
} from '@/types/scenario/BattleMission';

import {
  BiomeType,
  type IGeneratedScenario,
  ScenarioObjectiveType,
} from '@/types/scenario';
import { titleWords } from '@/utils/formatting/titleWords';
import { LANDFORM_WORDS } from '@/utils/gameplay/battlefield/siteWords';

export type QuickGameScenarioType = NonNullable<
  IQuickGameScenarioConfig['scenarioType']
>;

export interface IQuickGameScenario {
  readonly label: string;
  readonly objective: ScenarioObjectiveType;
  /** Absent: the battle is won by destroying the enemy force. */
  readonly mission?: Omit<IBattleMissionSetting, 'convoy'>;
  /** How it is won, true to `objectives/battleMission.ts`. */
  readonly summary: string;
  /** What wiping a side out does besides, for a mission. */
  readonly wipeOut?: string;
  /** Ground used when the player leaves the biome to chance. */
  readonly biome?: BiomeType;
}

const WIPE_OUT = 'Destroying a whole force also decides the battle.';
/** Open ground beside the convoy's road (`quickGameConvoyRoad.ts`). */
const CONVOY_BIOME = BiomeType.Plains;

export const QUICK_GAME_SCENARIOS: Readonly<
  Record<QuickGameScenarioType, IQuickGameScenario>
> = {
  Annihilation: {
    label: 'Annihilation',
    objective: ScenarioObjectiveType.Destroy,
    summary: 'Destroy every enemy unit or force it off the map.',
  },
  CTF: {
    label: 'Base Assault',
    objective: ScenarioObjectiveType.Capture,
    mission: { kind: 'base', attacker: 'player' },
    summary:
      'Take the enemy base: hold it 2 turns in a row with more units within 1 hex than the enemy. After the last turn, whoever holds the base wins.',
    wipeOut: WIPE_OUT,
  },
  Defend: {
    label: 'Base Defense',
    objective: ScenarioObjectiveType.Defend,
    mission: { kind: 'base', attacker: 'opponent' },
    summary:
      'Keep your base: the enemy wins by holding it 2 turns in a row with more units within 1 hex than you. After the last turn, whoever holds the base wins.',
    wipeOut: WIPE_OUT,
  },
  Breakthrough: {
    label: 'Breakthrough',
    objective: ScenarioObjectiveType.Breakthrough,
    mission: { kind: 'breakthrough', attacker: 'player' },
    summary:
      'Before the turns run out, 66% of your force must end a move on the far (north) edge and leave. Crippled units do not count.',
    wipeOut: WIPE_OUT,
  },
  ControlPoints: {
    label: 'Control Points',
    objective: ScenarioObjectiveType.Custom,
    mission: { kind: 'control_points', attacker: 'player' },
    summary:
      'Hold points with more units within 1 hex. Each turn, one of your own and one enemy point pay 1 victory point and all four pay 2; the higher total after the last turn wins.',
    wipeOut:
      'If a force is destroyed the battle ends and the higher total wins; a level total goes to the survivor.',
  },
  ConvoyEscort: {
    label: 'Convoy Escort',
    objective: ScenarioObjectiveType.Escort,
    mission: { kind: 'convoy', attacker: 'player' },
    summary:
      'Your side gets 4 Convoy Trucks, outside the Battle Value balance, and a road to the far (north) edge. 3 of them must leave over that edge before the turns run out.',
    wipeOut: WIPE_OUT,
    biome: CONVOY_BIOME,
  },
  ConvoyRaid: {
    label: 'Convoy Raid',
    objective: ScenarioObjectiveType.Escort,
    mission: { kind: 'convoy', attacker: 'opponent' },
    summary:
      'The enemy gets 4 Convoy Trucks, outside the Battle Value balance, and a road to the far (south) edge. It wins if 3 of them leave over that edge before the turns run out.',
    wipeOut: WIPE_OUT,
    biome: CONVOY_BIOME,
  },
};

type IBattleMissionChoice = IQuickGameScenario & {
  readonly mission: EncounterMission;
};

/** The missions other battles offer: every one that brings no trucks. */
export const BATTLE_MISSIONS: readonly IBattleMissionChoice[] = Object.values(
  QUICK_GAME_SCENARIOS,
).flatMap((scenario) =>
  scenario.mission && scenario.mission.kind !== 'convoy'
    ? [{ ...scenario, mission: scenario.mission }]
    : [],
);

/** The convoy a campaign's player orders stopped; only it brings the trucks. */
export const INTERDICTION: IBattleMissionChoice = {
  label: 'Convoy Interdiction',
  objective: ScenarioObjectiveType.Escort,
  mission: { kind: 'convoy', attacker: 'opponent' },
  summary: 'Destroy 3 of 4 trucks before they escape.',
  wipeOut: WIPE_OUT,
};

/** How the setups name a mission. */
export function battleMissionNamed(
  mission: EncounterMission | undefined,
): IBattleMissionChoice | undefined {
  return [...BATTLE_MISSIONS, INTERDICTION].find(
    (each) =>
      each.mission.kind === mission?.kind &&
      (each.mission.kind === 'control_points' ||
        each.mission.attacker === mission.attacker),
  );
}

/** What a setup's choice means; a setup without one is Annihilation. */
export function quickGameScenario(
  config: IQuickGameScenarioConfig | undefined,
): IQuickGameScenario {
  return QUICK_GAME_SCENARIOS[config?.scenarioType ?? 'Annihilation'];
}

/** The side that brings a convoy in this setup, if it has one. */
export function quickGameConvoySide(
  config: IQuickGameScenarioConfig | undefined,
): 'player' | 'opponent' | undefined {
  const { mission } = quickGameScenario(config);
  return mission?.kind === 'convoy' ? mission.attacker : undefined;
}

/** The mission a launch records, naming the trucks of a convoy. */
export function quickGameMission({
  playerForce,
  opponentForce,
  scenarioConfig,
}: IQuickGameInstance): IBattleMissionSetting | undefined {
  const { mission } = quickGameScenario(scenarioConfig);
  if (mission?.kind !== 'convoy') return mission;
  const units = [...playerForce.units, ...(opponentForce?.units ?? [])];
  return {
    ...mission,
    convoy: units.filter((u) => u.isConvoy).map((u) => u.instanceId),
  };
}

export const quickGameLandformName = (landform: Landform): string =>
  titleWords(LANDFORM_WORDS[landform]);

/** What the map a scenario is fought on is called, and what ground it is. */
export function quickGameMapWords({
  battlefield,
  mapPreset,
}: Pick<IGeneratedScenario, 'battlefield' | 'mapPreset'>): {
  readonly name: string;
  readonly detail: string;
} {
  if (!battlefield) return { name: mapPreset.name, detail: mapPreset.biome };
  const { climate, landform } = battlefield.origin.recipe.site;
  return {
    name: battlefield.board.name,
    detail: `${titleWords(climate)} ${quickGameLandformName(landform)}`,
  };
}
