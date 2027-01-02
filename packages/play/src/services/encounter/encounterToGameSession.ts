/**
 * Encounter → GameSession bridge
 *
 * Pure helpers that translate an IEncounter (with resolved forces + pilots)
 * into the shapes expected by the gameplay layer (IGameConfig, IGameUnit[]).
 *
 * Kept sync and side-effect-free so EncounterService.launchEncounter can
 * compose it without adopting async. Force and pilot lookups are threaded in
 * as dependencies rather than imported, which keeps the helper trivially
 * testable without mocking service singletons.
 */

import type { IEncounter, IVictoryCondition } from '@/types/encounter';
import type { IForce } from '@/types/force';
import type { IPilot } from '@/types/pilot';

import { DEFAULT_GUNNERY, DEFAULT_PILOTING } from '@/constants/PilotConstants';
import {
  assignedPilot,
  PILOTS_NOT_LOADED,
  pilotsLoaded,
} from '@/lib/battle-session/assignedPilot';
import { encounterForceSummaries } from '@/lib/replay-library/forceSummary';
import { VictoryConditionType } from '@/types/encounter';
import {
  GameSide,
  type IEncounterMeta,
  type IGameConfig,
  type IGameUnit,
} from '@/types/gameplay';
import { arrivalsOfSide } from '@/utils/gameplay/arrivalTurn';
import { recordOfSize, sizeOfMap } from '@/utils/gameplay/boardShape';
import { crippleVictoryToken } from '@/utils/gameplay/objectives/crippleCondition';
import { customVictoryToken } from '@/utils/gameplay/objectives/customCondition';
import { missionVictoryToken } from '@/utils/gameplay/objectives/missionCondition';
import { RETREAT_VICTORY_TOKEN } from '@/utils/gameplay/objectives/retreatCondition';
import { projectAssignedPilotAbilities } from '@/utils/gameplay/pilotAbilityProjection';

/**
 * How a battle opening records a condition. The engine reads the Cripple,
 * Retreat and Custom entries (`crippleVictory.ts`, `retreatVictory.ts`,
 * `customVictory.ts`); the turn limit is its own config field.
 */
function victoryConditionToString(condition: IVictoryCondition): string {
  switch (condition.type) {
    case VictoryConditionType.DestroyAll:
      return 'destroy_all';
    case VictoryConditionType.Retreat:
      return RETREAT_VICTORY_TOKEN;
    case VictoryConditionType.Mission:
      return condition.mission
        ? missionVictoryToken(condition.mission)
        : 'destroy_all';
    case VictoryConditionType.TurnLimit:
      return `turn_limit:${condition.turnLimit ?? 0}`;
    case VictoryConditionType.Cripple:
      return crippleVictoryToken(condition.threshold);
    case VictoryConditionType.Custom:
    default:
      return customVictoryToken(condition.description);
  }
}

/**
 * Derive turn limit from victory conditions. If no TurnLimit condition is
 * present, the engine's 0 means "no limit".
 */
function deriveTurnLimit(conditions: readonly IVictoryCondition[]): number {
  const turnCondition = conditions.find(
    (c) => c.type === VictoryConditionType.TurnLimit,
  );
  return turnCondition?.turnLimit ?? 0;
}

/**
 * Optional campaign
 * linkage threaded through `EncounterService.launchEncounter` into the
 * resulting `IGameSession.config`. The engine itself never looks at
 * these — they're carried so `InteractiveSession.getOutcome()` can stamp
 * the `ICombatOutcome` with contract/scenario IDs the campaign store
 * uses to route the post-battle pipeline.
 */
export interface IEncounterLinkage {
  readonly campaignId?: string | null;
  readonly contractId?: string | null;
  readonly scenarioId?: string | null;
}

/**
 * Build an IGameConfig from an encounter's map/victory/optional-rules fields.
 * Pure and sync — no force lookups required.
 *
 * The optional `linkage` argument carries round-trip identifiers
 * (contractId, scenarioId). The encounter's own id is always written to
 * `config.encounterId` so consumers never need to chase it through the
 * encounter repository.
 */
export function buildGameConfigFromEncounter(
  encounter: IEncounter,
  linkage: IEncounterLinkage = {},
): IGameConfig {
  return {
    ...recordOfSize(sizeOfMap(encounter.mapConfig)),
    turnLimit: deriveTurnLimit(encounter.victoryConditions),
    victoryConditions: encounter.victoryConditions.map(
      victoryConditionToString,
    ),
    optionalRules: [...encounter.optionalRules],
    ...(encounter.mapConfig.conditions && {
      environmentalConditions: encounter.mapConfig.conditions,
    }),
    encounterId: encounter.id,
    campaignId: linkage.campaignId ?? null,
    contractId: linkage.contractId ?? null,
    scenarioId: linkage.scenarioId ?? null,
  };
}

/** Resolvers injected by the service layer for force/pilot lookup. */
export interface IEncounterResolvers {
  readonly getForceById: (id: string) => IForce | null;
  readonly getPilotById: (id: string) => IPilot | null;
}

interface IBuildGameUnitsResult {
  readonly units: readonly IGameUnit[];
  readonly errors: readonly string[];
}

/**
 * Build IGameUnit[] from an encounter's resolved forces + pilot assignments.
 * Returns both the built units and any structural errors (missing force,
 * force with no assignments, etc.) so the caller can report them cleanly.
 *
 * If an opForConfig is present instead of an explicit opponent force, the
 * opponent side is returned empty and the caller is expected to generate
 * the OpFor separately — this stays compatible with the existing
 * generate-OpFor-later flow in the UI.
 */
export function buildGameUnitsFromEncounter(
  encounter: IEncounter,
  resolvers: IEncounterResolvers,
): IBuildGameUnitsResult {
  const errors: string[] = [];

  if (!encounter.playerForce) {
    errors.push('Encounter has no player force assigned');
    return { units: [], errors };
  }

  const playerForce = resolvers.getForceById(encounter.playerForce.forceId);
  if (!playerForce) {
    errors.push(
      `Player force ${encounter.playerForce.forceId} could not be resolved`,
    );
    return { units: [], errors };
  }

  if (!pilotsLoaded(playerForce, resolvers.getPilotById)) {
    errors.push(PILOTS_NOT_LOADED);
    return { units: [], errors };
  }

  const playerUnits = assignmentsToGameUnits(
    playerForce,
    GameSide.Player,
    resolvers.getPilotById,
    encounter,
  );
  if (playerUnits.length === 0) {
    errors.push('Player force has no assigned units');
  }

  let opponentUnits: readonly IGameUnit[] = [];
  if (encounter.opponentForce) {
    const opponentForce = resolvers.getForceById(
      encounter.opponentForce.forceId,
    );
    if (!opponentForce) {
      errors.push(
        `Opponent force ${encounter.opponentForce.forceId} could not be resolved`,
      );
    } else if (!pilotsLoaded(opponentForce, resolvers.getPilotById)) {
      errors.push(PILOTS_NOT_LOADED);
    } else {
      opponentUnits = assignmentsToGameUnits(
        opponentForce,
        GameSide.Opponent,
        resolvers.getPilotById,
        encounter,
      );
      if (opponentUnits.length === 0) {
        errors.push('Opponent force has no assigned units');
      }
    }
  } else if (!encounter.opForConfig) {
    errors.push('Encounter has neither an opponent force nor an OpFor config');
  }

  return {
    units: [...playerUnits, ...opponentUnits],
    errors,
  };
}

function assignmentsToGameUnits(
  force: IForce,
  side: GameSide,
  getPilotById: (id: string) => IPilot | null,
  { optionalRules, mapConfig }: IEncounter,
): readonly IGameUnit[] {
  const units: IGameUnit[] = [];
  const arrivalOf = arrivalsOfSide(
    force.assignments.flatMap(({ id, unitId }) => (unitId ? [id] : [])),
    mapConfig.arrivals,
    mapConfig.aboard,
  );

  for (const assignment of force.assignments) {
    if (!assignment.unitId) continue;

    const pilot = assignedPilot(assignment.pilotId, getPilotById);
    const carrier = mapConfig.aboard?.[assignment.id];
    units.push({
      id: `${force.id}:${assignment.id}`,
      name: pilot?.callsign ?? pilot?.name ?? assignment.id,
      side,
      unitRef: assignment.unitId,
      pilotRef: assignment.pilotId ?? '',
      gunnery: pilot?.skills.gunnery ?? DEFAULT_GUNNERY,
      piloting: pilot?.skills.piloting ?? DEFAULT_PILOTING,
      ...projectAssignedPilotAbilities(
        pilot,
        optionalRules,
        assignment.position,
      ),
      ...arrivalOf(assignment.id),
      ...(carrier && { startAboard: `${force.id}:${carrier}` }),
    });
  }

  return units;
}

/**
 * What the opening records about its encounter. `units` are the units that
 * fight: they describe a side whose encounter stores no force (a co-op
 * mission never stores one).
 */
export function buildEncounterMeta(
  encounter: IEncounter,
  units: readonly IGameUnit[],
): IEncounterMeta {
  return {
    encounterId: encounter.id,
    encounterName: encounter.name,
    templateType: encounter.template ?? null,
    ...encounterForceSummaries(encounter, units),
  };
}
