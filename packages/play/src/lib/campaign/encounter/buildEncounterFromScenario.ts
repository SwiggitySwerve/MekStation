/**
 * Scenario-event → encounter builder
 *
 * Maps a `scenario_generated` day
 * event payload onto a launchable `IEncounter`. The OpFor force is
 * BV-matched to `opForBV` (D2 / open question — BV-matched force, richer
 * composition deferred), the victory conditions are derived from
 * `scenarioType`, and the map config is derived from the scenario
 * conditions. The resulting encounter carries `campaignMeta` so every
 * downstream step threads linkage back to the contract.
 *
 * Pure and sync — no IO, no random. The scenario id is deterministic
 * (`scenarioGenerationProcessor` builds it from contract/team/date), so
 * a re-run of the same day produces an identical encounter.
 *
 * @module lib/campaign/encounter/buildEncounterFromScenario
 */

import type { ICampaign } from '@/types/campaign/Campaign';
import type { IContractBattle } from '@/types/campaign/ContractBattle';
import type { IScenarioConditions } from '@/types/campaign/scenario/scenarioTypes';
import type {
  IEncounter,
  IMapConfiguration,
  IOpForConfig,
  IVictoryCondition,
} from '@/types/encounter';
import type { IEnvironmentalConditions } from '@/types/gameplay';
import type { EncounterMission } from '@/types/scenario/BattleMission';

import {
  ATMOSPHERE_OPTIONS,
  battleConditions,
  type BattleWeather,
  WEATHER_OPTIONS,
} from '@/constants/scenario/battleConditions';
import {
  EncounterStatus,
  PilotSkillTemplate,
  TerrainPreset,
  VictoryConditionType,
} from '@/types/encounter';
import { extremeTemperature } from '@/types/gameplay/EnvironmentalConditions';
import { CONVOY_INTERDICTION } from '@/utils/gameplay/convoy/convoy';
import { campaignOptionalRules } from '@/utils/gameplay/quirkModifiers';

import { INTERCEPTION } from '../contracts/interception';

/**
 * The shape of the `scenario_generated` day-event `data` payload, as
 * emitted by `scenarioGenerationProcessor.createScenarioEventData`. We
 * declare only the fields the bridge consumes so the builder is
 * self-contained and does not import the processor.
 */
export interface IScenarioGeneratedPayload {
  /** Selected AtB scenario type (e.g. 'standup', 'base_attack'). */
  readonly scenarioType: string;
  /** Whether the player force is the attacker. */
  readonly isAttacker: boolean;
  /** Opposing-force Battle Value target. */
  readonly opForBV: number;
  /** Environmental conditions for the scenario. */
  readonly conditions: IScenarioConditions;
  /** Combat team (force) id assigned to the scenario. */
  readonly teamId: string;
  /** Contract this scenario was generated for. */
  readonly contractId: string;
  /** Contract display name. */
  readonly contractName: string;
  /** Deterministic scenario id (linkage key). */
  readonly scenarioId: string;
}

/**
 * Derive victory conditions from the AtB scenario type.
 *
 * A base attack is fought for the base and a breakthrough for the far edge,
 * once it is known who attacks. Standup is a destruction fight; hold-the-line,
 * chase and extraction are cripple-and-disengage. The mapping is deterministic
 * so re-running a day yields identical conditions.
 */
function deriveVictoryConditions(
  scenarioType: string,
  isAttacker?: boolean,
): readonly IVictoryCondition[] {
  if (scenarioType === CONVOY_INTERDICTION)
    // As in MekHQ, no turn limit: the convoy gets away or it does not.
    return [
      {
        type: VictoryConditionType.Mission,
        mission: { kind: 'convoy', attacker: 'opponent' },
      },
    ];
  const mission = MISSION_BY_SCENARIO[scenarioType];
  if (mission && isAttacker !== undefined)
    return [
      {
        type: VictoryConditionType.Mission,
        mission: {
          kind: mission.kind,
          attacker: isAttacker ? 'player' : 'opponent',
        },
      },
      { type: VictoryConditionType.TurnLimit, turnLimit: mission.turnLimit },
    ];
  return (
    VICTORY_CONDITIONS_BY_SCENARIO[scenarioType] ?? [
      { type: VictoryConditionType.DestroyAll },
    ]
  );
}

/** The scenario types whose objective a battle can judge. */
const MISSION_BY_SCENARIO: Readonly<
  Record<
    string,
    { readonly kind: EncounterMission['kind']; readonly turnLimit: number }
  >
> = {
  base_attack: { kind: 'base', turnLimit: 15 },
  breakthrough: { kind: 'breakthrough', turnLimit: 12 },
};

const VICTORY_CONDITIONS_BY_SCENARIO: Record<
  string,
  readonly IVictoryCondition[]
> = {
  standup: [{ type: VictoryConditionType.DestroyAll }],
  breakthrough: [{ type: VictoryConditionType.DestroyAll }],
  hold_the_line: [
    { type: VictoryConditionType.Cripple, threshold: 50 },
    { type: VictoryConditionType.TurnLimit, turnLimit: 15 },
  ],
  base_attack: [
    { type: VictoryConditionType.Cripple, threshold: 50 },
    { type: VictoryConditionType.TurnLimit, turnLimit: 15 },
  ],
  chase: [
    { type: VictoryConditionType.Cripple, threshold: 50 },
    { type: VictoryConditionType.TurnLimit, turnLimit: 12 },
  ],
  extraction: [
    { type: VictoryConditionType.Cripple, threshold: 50 },
    { type: VictoryConditionType.TurnLimit, turnLimit: 12 },
  ],
  hide_and_seek: [
    { type: VictoryConditionType.Cripple, threshold: 50 },
    { type: VictoryConditionType.TurnLimit, turnLimit: 12 },
  ],
  // As in MekHQ, no turn limit.
  [INTERCEPTION]: [{ type: VictoryConditionType.Cripple, threshold: 33 }],
  probe: [
    { type: VictoryConditionType.Cripple, threshold: 40 },
    { type: VictoryConditionType.TurnLimit, turnLimit: 10 },
  ],
  recon_raid: [
    { type: VictoryConditionType.Cripple, threshold: 40 },
    { type: VictoryConditionType.TurnLimit, turnLimit: 10 },
  ],
};

/**
 * Derive the map terrain from scenario weather/atmosphere conditions.
 *
 * Sandstorm / dense atmosphere lean to rough terrain; fog / snow lean
 * to wooded cover; everything else stays clear. MVP-grade — richer
 * terrain authoring is out of scope for this change.
 */
function deriveTerrain(conditions: IScenarioConditions): TerrainPreset {
  if (conditions.weather === 'sandstorm') return TerrainPreset.Rough;
  if (conditions.weather === 'fog' || conditions.weather === 'snow') {
    return TerrainPreset.LightWoods;
  }
  if (conditions.atmosphere === 'dense') return TerrainPreset.Rough;
  return TerrainPreset.Clear;
}

const WEATHER: Readonly<
  Record<NonNullable<IScenarioConditions['weather']>, BattleWeather>
> = {
  clear: 'clear',
  light_rain: 'light_rain',
  heavy_rain: 'heavy_rain',
  // MegaMek 48fcb2f64 PlanetaryConditions.java:340-350 gives sleet the same
  // penalty as moderate snow.
  sleet: 'snow',
  snow: 'snow',
  fog: 'heavy_fog',
  sandstorm: 'blowing_sand',
};

/**
 * The scenario's light, weather, wind, gravity, air and temperature, as the
 * battle uses them. Offers made earlier drew temperatures that are never
 * extreme, and their 'dense', 'toxic' and 'tainted' pressures do nothing.
 */
export function battleConditionsOf({
  light,
  weather = 'clear',
  wind,
  gravity = 1,
  atmosphere,
  taint,
  taintKind,
  temperature,
}: IScenarioConditions): IEnvironmentalConditions {
  return battleConditions({
    ...(light && { light }),
    ...(wind && { wind }),
    ...WEATHER_OPTIONS.find(({ value }) => value === WEATHER[weather])?.sets,
    gravity: Math.round(gravity * 100) / 100,
    atmosphere:
      ATMOSPHERE_OPTIONS.find(({ value }) => value === atmosphere)?.value ??
      'standard',
    ...(taint && { taint }),
    ...(taintKind && { taintKind }),
    temperature: extremeTemperature(temperature),
  });
}

/**
 * Derive the encounter map configuration from scenario conditions.
 *
 * The radius scales with the OpFor BV (bigger forces need more board);
 * the player always deploys south, opponent north. Deterministic.
 */
function deriveMapConfiguration(
  conditions: IScenarioConditions,
  opForBV: number,
): IMapConfiguration {
  // Bigger forces get a larger board: ≤3000 BV → 6, ≤8000 → 8, else 12.
  const radius = opForBV <= 3000 ? 6 : opForBV <= 8000 ? 8 : 12;
  return {
    radius,
    terrain: deriveTerrain(conditions),
    playerDeploymentZone: 'south',
    opponentDeploymentZone: 'north',
    conditions: battleConditionsOf(conditions),
  };
}

/**
 * Build the OpFor generation config. The force is BV-matched to the
 * scenario's `opForBV` (BV-matched force
 * for this change; richer composition deferred). Pilot skill defaults
 * to Regular.
 */
function deriveOpForConfig(opForBV: number): IOpForConfig {
  return {
    targetBV: Math.max(0, Math.round(opForBV)),
    pilotSkillTemplate: PilotSkillTemplate.Regular,
  };
}

/**
 * Build a launchable `IEncounter` from a `scenario_generated` event
 * payload and the owning campaign.
 *
 * The encounter:
 *   - is `Ready`-status when a player force is resolvable from the
 *     contract's assigned combat team, else `Draft`;
 *   - carries `campaignMeta = { campaignId, contractId, scenarioId }`;
 *   - has a deterministic id `enc-<scenarioId>` so the bridge can
 *     idempotently key on it.
 *
 * @param payload - the `scenario_generated` event `data` payload
 * @param campaign - the campaign that owns the scenario
 * @param createdAt - ISO timestamp (caller-supplied for determinism)
 */
export function buildEncounterFromScenario(
  payload: IScenarioGeneratedPayload,
  campaign: ICampaign,
  createdAt: string,
): IEncounter {
  const opForConfig = deriveOpForConfig(payload.opForBV);
  const victoryConditions = deriveVictoryConditions(
    payload.scenarioType,
    payload.isAttacker,
  );
  const mapConfig = deriveMapConfiguration(payload.conditions, payload.opForBV);

  // Resolve the player force from the contract's assigned combat team.
  // The team id IS a force id (see `ICombatTeam.forceId`). When the
  // force is present in the campaign, the encounter is launch-ready;
  // otherwise it persists as a Draft the player completes manually.
  const playerForce = campaign.forces.get(payload.teamId) ?? null;
  const playerForceRef = playerForce
    ? {
        forceId: playerForce.id,
        forceName: playerForce.name,
        // BV / unit count are hydrated by EncounterService at launch
        // time; the bridge records the reference shell.
        totalBV: 0,
        unitCount: playerForce.unitIds.length,
      }
    : undefined;

  return {
    id: `enc-${payload.scenarioId}`,
    name: `${payload.contractName}: ${formatScenarioType(payload.scenarioType)}`,
    description: `Campaign scenario generated for contract ${payload.contractName}.`,
    status: playerForceRef ? EncounterStatus.Ready : EncounterStatus.Draft,
    playerForce: playerForceRef,
    opForConfig,
    mapConfig,
    victoryConditions,
    optionalRules: campaignOptionalRules(campaign.options),
    createdAt,
    updatedAt: createdAt,
    campaignMeta: {
      campaignId: campaign.id,
      contractId: payload.contractId,
      scenarioId: payload.scenarioId,
    },
  };
}

/**
 * Turn an AtB scenario-type slug into a human-readable label
 * (`base_attack` → `Base Attack`).
 */
export function formatScenarioType(scenarioType: string): string {
  return scenarioType
    .split('_')
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

/**
 * The map radius that gives each unit about nine hexes, the enemy at its
 * largest included.
 */
const roomyRadius = (playerUnits: number): number =>
  Math.ceil(Math.sqrt(7.5 * playerUnits) - 0.5);

/** The map radius of a mission: the middle board size, or more when crowded. */
export function missionMapRadius(playerUnits: number): number {
  return Math.max(8, roomyRadius(playerUnits));
}

/** Whether a loaded board leaves so many units a side little room. */
export const isCrowded = (radius: number, playerUnits: number): boolean =>
  radius < roomyRadius(playerUnits);

/** A shorter road leaves no time to stop a convoy. */
const CONVOY_RADIUS = 12;

/** The map and the goal of a contract battle. */
export function battleSetup(
  {
    scenarioType,
    isAttacker,
    conditions,
  }: Pick<IContractBattle, 'scenarioType' | 'isAttacker' | 'conditions'>,
  /** Units the players send, where the map is really built. */
  playerUnits = 0,
): Pick<IEncounter, 'mapConfig' | 'victoryConditions'> {
  return {
    mapConfig: {
      ...deriveMapConfiguration(conditions, 0),
      // MekHQ's hills, which the presets do not have.
      ...(scenarioType === INTERCEPTION && { terrain: TerrainPreset.Rough }),
      radius: Math.max(
        missionMapRadius(playerUnits),
        scenarioType === CONVOY_INTERDICTION ? CONVOY_RADIUS : 0,
      ),
    },
    victoryConditions: deriveVictoryConditions(scenarioType, isAttacker),
  };
}

/** The last turn of a contract battle. */
export const battleLastTurn = (battle: IContractBattle): number | undefined =>
  battleSetup(battle).victoryConditions.find(({ turnLimit }) => turnLimit)
    ?.turnLimit;
