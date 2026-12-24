/**
 * The scenario types of a Quick Game. This table is the one owner of what a
 * setup choice means: its name, the scenario it asks the generator for, the
 * battle mission it records and how the screen says it is won. The ids are
 * stored in saved setups.
 */
import type {
  IQuickGameInstance,
  IQuickGameScenarioConfig,
  IQuickGameUnit,
} from '@/types/quickgame';
import type {
  EncounterMission,
  IBattleMissionSetting,
} from '@/types/scenario/BattleMission';

import { createQuickGameUnitRecord } from '@/lib/battle-session/quickGameBV';
import { BiomeType, ScenarioObjectiveType } from '@/types/scenario';
import { ENCOUNTER_MISSION_KINDS } from '@/types/scenario/BattleMission';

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
/** Trucks are wheeled and cannot enter woods, so a convoy keeps to the plains. */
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
      'Your side gets 4 Convoy Trucks, outside the Battle Value balance. 3 of them must leave over the far (north) edge before the turns run out.',
    wipeOut: WIPE_OUT,
    biome: CONVOY_BIOME,
  },
  ConvoyRaid: {
    label: 'Convoy Raid',
    objective: ScenarioObjectiveType.Escort,
    mission: { kind: 'convoy', attacker: 'opponent' },
    summary:
      'The enemy gets 4 Convoy Trucks, outside the Battle Value balance. It wins if 3 of them leave over the far (south) edge before the turns run out.',
    wipeOut: WIPE_OUT,
    biome: CONVOY_BIOME,
  },
};

/** The missions other battles offer: every one that brings no trucks. */
export const BATTLE_MISSIONS: readonly (IQuickGameScenario & {
  readonly mission: EncounterMission;
})[] = Object.values(QUICK_GAME_SCENARIOS).flatMap((scenario) => {
  const kind = ENCOUNTER_MISSION_KINDS.find(
    (each) => each === scenario.mission?.kind,
  );
  return scenario.mission && kind
    ? [{ ...scenario, mission: { ...scenario.mission, kind } }]
    : [];
});

/** How the setups name a mission. */
export function battleMissionNamed(
  mission: EncounterMission | undefined,
): (typeof BATTLE_MISSIONS)[number] | undefined {
  return BATTLE_MISSIONS.find(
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

const CONVOY_SIZE = 4;

/** The side that brings a convoy in this setup, if it has one. */
export function quickGameConvoySide(
  config: IQuickGameScenarioConfig | undefined,
): 'player' | 'opponent' | undefined {
  const { mission } = quickGameScenario(config);
  return mission?.kind === 'convoy' ? mission.attacker : undefined;
}

/**
 * The published unarmed Flatbed Truck (Introductory, wheeled 5/8). Recorded at
 * 0 Battle Value: a truck counts in no balance.
 */
function convoyTrucks(): IQuickGameUnit[] {
  return Array.from({ length: CONVOY_SIZE }, (_, index) => ({
    ...createQuickGameUnitRecord({
      sourceUnitId: 'vehicles:flatbed-truck',
      name: `Convoy Truck ${index + 1}`,
      chassis: 'Flatbed Truck',
      variant: '',
      bv: 0,
      tonnage: 10,
      gunnery: 4,
      piloting: 5,
      maxArmor: {},
      maxStructure: {},
    }),
    instanceId: `convoy-truck-${index + 1}`,
    isConvoy: true,
  }));
}

/**
 * The game as it is fought: the escorted side with its trucks. Its totals stay
 * those of the fighting units. Trucks of an earlier launch are replaced.
 */
export function withConvoyTrucks<T extends IQuickGameInstance>(game: T): T {
  const side = quickGameConvoySide(game.scenarioConfig);
  if (!side) return game;
  const key = side === 'player' ? 'playerForce' : 'opponentForce';
  const force = game[key];
  if (!force) return game;
  return {
    ...game,
    [key]: {
      ...force,
      units: [
        ...force.units.filter((unit) => !unit.isConvoy),
        ...convoyTrucks(),
      ],
    },
  };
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
