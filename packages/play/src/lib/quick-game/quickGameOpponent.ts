import type {
  IEnvironmentalConditions,
  IGameCreatedPayload,
  IHexGrid,
} from '@/types/gameplay';
/**
 * The enemy force of a Quick Game: what is asked of the generator, the force
 * built from its answer, and how the two compare.
 */
import type {
  IQuickGameForce,
  IQuickGameInstance,
  IQuickGameScenarioConfig,
} from '@/types/quickgame';

import { battleConditions } from '@/constants/scenario/battleConditions';
import {
  getModifierById,
  getModifierConditions,
} from '@/constants/scenario/modifiers';
import { type Faction, FACTION_NAMES } from '@/constants/scenario/rats';
import { getScenarioTemplatesByObjective } from '@/constants/scenario/templates';
import {
  computeQuickGameForceTotals,
  createQuickGameUnitRecord,
} from '@/lib/battle-session/quickGameBV';
import { OPFOR_BV_TOLERANCE } from '@/services/generators';
import {
  type BiomeType,
  type IGeneratedScenario,
  type IOpForGeneratorResult,
  type IScenarioGeneratorConfig,
  OpForSkillLevel,
  ScenarioObjectiveType,
} from '@/types/scenario';
import { getEraDefinition } from '@/types/temporal/Era';
import { parseUnitReference } from '@/types/unit/UnitIndex';
import { plural } from '@/utils/formatting/plural';
import { layMinefields } from '@/utils/gameplay/minefields/minefieldSetting';

import { resolveQuickGameEnemy } from './quickGameEnemyFaction';

const OBJECTIVES: Readonly<
  Record<
    NonNullable<IQuickGameScenarioConfig['scenarioType']>,
    ScenarioObjectiveType
  >
> = {
  Annihilation: ScenarioObjectiveType.Destroy,
  CTF: ScenarioObjectiveType.Capture,
  Defend: ScenarioObjectiveType.Defend,
  Breakthrough: ScenarioObjectiveType.Breakthrough,
};

const SKILLS: Readonly<
  Record<NonNullable<IQuickGameScenarioConfig['aiTier']>, OpForSkillLevel>
> = {
  Green: OpForSkillLevel.Green,
  Regular: OpForSkillLevel.Regular,
  Veteran: OpForSkillLevel.Veteran,
  Elite: OpForSkillLevel.Elite,
};

const objectiveOf = (
  config: IQuickGameScenarioConfig | undefined,
): ScenarioObjectiveType => OBJECTIVES[config?.scenarioType ?? 'Annihilation'];

/** What this game's setup asks of the scenario generator. */
export function quickGameScenarioRequest(
  { playerForce, scenarioConfig }: IQuickGameInstance,
  seed: number,
): IScenarioGeneratorConfig {
  const { faction, era } = resolveQuickGameEnemy(scenarioConfig);
  const fieldsPlatoon = playerForce.units.some(
    ({ sourceUnitId }) =>
      parseUnitReference(sourceUnitId).family === 'infantry',
  );
  return {
    playerBV: playerForce.totalBV,
    playerUnitCount: playerForce.units.length,
    faction,
    era,
    // Only a chosen era bars newer machines: an older save keeps its list.
    year: scenarioConfig.era && getEraDefinition(era)?.endYear,
    difficulty: scenarioConfig.difficulty,
    maxModifiers: scenarioConfig.modifierCount,
    // A platoon cannot fight in extreme heat or cold (assertPlatoonCanFight),
    // so none is drawn; a temperature the player chose stands.
    conditions: fieldsPlatoon
      ? { temperature: 'normal', ...scenarioConfig.conditions }
      : scenarioConfig.conditions,
    allowNegativeModifiers: scenarioConfig.allowNegativeModifiers,
    biome: (scenarioConfig.biome as BiomeType) || undefined,
    scenarioType: objectiveOf(scenarioConfig),
    skillLevel: SKILLS[scenarioConfig.aiTier ?? 'Regular'],
    seed,
  };
}

/**
 * The conditions this game is fought in: what its modifiers set, under what
 * the player chose. Undefined on an ordinary clear day.
 */
export function quickGameConditions({
  scenario,
  scenarioConfig,
}: Pick<IQuickGameInstance, 'scenario' | 'scenarioConfig'>):
  | IEnvironmentalConditions
  | undefined {
  const drawn = getModifierConditions(scenario?.modifiers ?? []);
  const chosen = scenarioConfig.conditions ?? {};
  return drawn || Object.keys(chosen).length > 0
    ? battleConditions({ ...drawn, ...chosen })
    : undefined;
}

/** The rules the player chose, and those this game's modifiers bring. */
export function quickGameRules({
  scenario,
  scenarioConfig,
}: Pick<IQuickGameInstance, 'scenario' | 'scenarioConfig'>):
  | readonly string[]
  | undefined {
  const brought = (scenario?.modifiers ?? []).flatMap(
    ({ id }) => getModifierById(id)?.implementation.optionalRules ?? [],
  );
  return brought.length
    ? [...(scenarioConfig.optionalRules ?? []), ...brought]
    : scenarioConfig.optionalRules;
}

/** The mines this game's modifiers lay, clear of both deployment rows. */
export function quickGameMinefields(
  { scenario }: Pick<IQuickGameInstance, 'scenario'>,
  grid: IHexGrid,
  seed: number,
): IGameCreatedPayload['minefields'] {
  const laid = (scenario?.modifiers ?? [])
    .map(({ id }) => getModifierById(id)?.implementation.minefields)
    .find(Boolean);
  return layMinefields(grid, seed, laid);
}

/** The generated enemy force as Quick Game units, valued with their pilots. */
export function quickGameOpponentForce(
  opFor: IOpForGeneratorResult,
): IQuickGameForce {
  const units = opFor.units.map((unit) =>
    createQuickGameUnitRecord({
      sourceUnitId: unit.sourceUnitId,
      name: unit.designation,
      chassis: unit.chassis,
      variant: unit.variant,
      bv: unit.bv,
      tonnage: unit.tonnage,
      gunnery: unit.pilot.gunnery,
      piloting: unit.pilot.piloting,
      pilotName: unit.pilot.name,
      maxArmor: {},
      maxStructure: {},
    }),
  );
  return {
    name: `${opFor.metadata.faction} Force`,
    units,
    ...computeQuickGameForceTotals(units),
  };
}

/** The Battle Value a scenario will ask for, before one is generated. */
export function expectedOpponentBV(
  playerBV: number,
  config: IQuickGameScenarioConfig | undefined,
): number {
  const [template] = getScenarioTemplatesByObjective(objectiveOf(config));
  return Math.round(
    playerBV *
      (config?.difficulty ?? 1) *
      (template?.defaultOpForMultiplier ?? 1),
  );
}

export type OpponentFit = 'close' | 'weaker' | 'stronger';

export interface IOpponentBalance {
  readonly asked: number;
  /** How the asked-for value came about. */
  readonly askedFrom: string;
  readonly actual: number;
  readonly fit: OpponentFit;
  /** Why the force is not worth exactly what was asked for. */
  readonly reasons: readonly string[];
}

const bv = (value: number): string =>
  `${Math.round(value).toLocaleString()} BV`;
const percent = (value: number): string => `${Math.round(value * 100)}%`;

function fitOf(value: number, target: number): OpponentFit {
  if (value < target * (1 - OPFOR_BV_TOLERANCE)) return 'weaker';
  if (value > target * (1 + OPFOR_BV_TOLERANCE)) return 'stronger';
  return 'close';
}

/** Why the machines alone, with standard pilots, miss the target. */
function rosterReason({
  units,
  totalBV,
  targetBV,
  metadata,
}: IOpForGeneratorResult): string | undefined {
  const gap = targetBV - totalBV;
  if (gap === 0) return undefined;
  const fit = fitOf(totalBV, targetBV);
  if (fit === 'close')
    return `Units come whole, so a roster within ${percent(OPFOR_BV_TOLERANCE)} of the target is accepted.`;
  if (fit === 'stronger')
    return `The last unit picked took the roster ${bv(-gap)} past the target.`;
  if (metadata.maxUnits !== undefined && units.length >= metadata.maxUnits)
    return `The roster stops at ${plural(units.length, 'unit')} for a force of your size, ${bv(gap)} short.`;
  const faction =
    FACTION_NAMES[metadata.faction as Faction] ?? metadata.faction;
  return `No unit on the ${faction} list fits the ${bv(gap)} left.`;
}

/** Compare the enemy force with what its scenario asked for. */
export function describeOpponentBalance(
  { opFor, template }: IGeneratedScenario,
  opponent: IQuickGameForce,
  aiTier: IQuickGameScenarioConfig['aiTier'],
): IOpponentBalance {
  const { targetBV, totalBV, metadata } = opFor;
  const scenarioShare = template.defaultOpForMultiplier;
  const skill = opponent.totalBV - totalBV;
  const roster = rosterReason(opFor);
  const pilots =
    skill !== 0 &&
    `${aiTier ?? 'Regular'} pilots ${skill > 0 ? 'raise' : 'lower'} its value by ${bv(Math.abs(skill))}.`;
  return {
    asked: targetBV,
    askedFrom: `${percent(metadata.difficultyMultiplier / scenarioShare)} Difficulty × ${percent(scenarioShare)} ${template.name}`,
    actual: opponent.totalBV,
    fit: fitOf(opponent.totalBV, targetBV),
    reasons: [roster, pilots].filter((reason) => !!reason) as string[],
  };
}
