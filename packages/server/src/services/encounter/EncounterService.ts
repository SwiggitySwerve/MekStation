import type { IEncounterSessionLinkOptions } from '@/services/encounter/EncounterLifecycle';
import type { IGameEvent } from '@/types/gameplay';
/**
 * Encounter Service
 *
 * Business logic layer for encounter management.
 * Provides high-level operations for encounter setup and launch.
 */
import type { IGameUnit } from '@/types/gameplay/GameSessionUnitTypes';

import { deriveCombatSeededGameUnits } from '@/engine/combatSeedDerivation';
import {
  attachRecordedCustomCombatSnapshots,
  type ReadCustomCombatDefinition,
} from '@/engine/InteractiveSession.recovery';
import { EncounterRulesRefused } from '@/lib/campaign/authority/encounterRules';
import {
  createSingleton,
  type SingletonFactory,
} from '@/services/core/createSingleton';
import {
  encounterSessionEvidenceError,
  normalizeLaunchId,
  validateContractLaunchLinkage,
} from '@/services/encounter/EncounterLifecycle';
import {
  buildEncounterMeta,
  buildGameConfigFromEncounter,
  buildGameUnitsFromEncounter,
} from '@/services/encounter/encounterToGameSession';
import {
  type IEncounter,
  type ICreateEncounterInput,
  type IUpdateEncounterInput,
  type IEncounterValidationResult,
  EncounterStatus,
  validateEncounter,
  SCENARIO_TEMPLATES,
  type ScenarioTemplateType,
} from '@/types/encounter';
import { createGameSession } from '@/utils/gameplay/gameSessionCore';
import { battlePatchError } from '@/utils/gameplay/houseRules';
import { identitySeed } from '@/utils/gameplay/identitySeed';
import { layMinefields } from '@/utils/gameplay/minefields/minefieldSetting';
import { createMinimalGrid } from '@/utils/gameplay/sessionTerrain';
import { generateUUID } from '@/utils/uuid';

import { getForceRepository } from '../forces/ForceRepository';
import { getPilotService } from '../pilots/PilotService';
import {
  hydrateEncounter,
  resetOrphanWarnDedup,
  type IEncounterWithForces,
} from './encounterHydration';
import {
  getEncounterRepository,
  type EncounterRepository,
  type IEncounterOperationResult,
} from './EncounterRepository';

// =============================================================================
// Launch Options
// =============================================================================

/**
 * Per `wire-encounter-to-campaign-round-trip` Wave 5: round-trip linkage
 * the campaign orchestrator passes when launching a scenario-generated
 * encounter. The fields are threaded onto the `IGameSession.config` so
 * `InteractiveSession.getOutcome()` can stamp the resulting
 * `ICombatOutcome` with the contract/scenario IDs the post-battle
 * processors need to advance contract status and award salvage.
 *
 * Standalone (non-campaign) encounters omit these — they default to null
 * on the config and the spec scenario "Standalone encounter has encounter
 * id only" passes naturally.
 */
export interface ILaunchEncounterOptions {
  readonly campaignId?: string | null;
  readonly contractId?: string | null;
  readonly scenarioId?: string | null;
  /**
   * Server launches inject `readServerCustomCombatDefinition`. Browser
   * callers may omit this so Core's adapter can use its API reader.
   */
  readonly readCustom?: ReadCustomCombatDefinition;
}

const deriveSeededGameUnits = deriveCombatSeededGameUnits;

async function resolveEncounterCustomCombatReader(
  explicit?: ReadCustomCombatDefinition,
): Promise<ReadCustomCombatDefinition | undefined> {
  if (explicit) {
    return explicit;
  }
  if (typeof window !== 'undefined') {
    return undefined;
  }
  const { readServerCustomCombatDefinition } =
    await import('@/services/units/serverCustomCombatDefinition');
  return readServerCustomCombatDefinition;
}

// =============================================================================
// Service Interface
// =============================================================================

// =============================================================================
// Service Implementation
// =============================================================================

export class EncounterService {
  private readonly repository: EncounterRepository;

  constructor() {
    this.repository = getEncounterRepository();
  }

  // ===========================================================================
  // Encounter CRUD
  // ===========================================================================

  createEncounter = (
    input: ICreateEncounterInput,
  ): IEncounterOperationResult => {
    const error = battlePatchError(input);
    if (error) return { success: false, error };
    // Validate input
    if (!input.name || input.name.trim().length === 0) {
      return {
        success: false,
        error: 'Encounter name is required',
      };
    }

    return this.repository.createEncounter(input);
  };

  getEncounter = (id: string): IEncounter | null => {
    return this.getEncounterWithForces(id)?.encounter ?? null;
  };

  getEncounterWithForces = (id: string): IEncounterWithForces | null => {
    const encounter = this.repository.getEncounterById(id);
    return encounter ? hydrateEncounter(encounter) : null;
  };

  getAllEncounters = (): readonly IEncounter[] => {
    return this.repository
      .getAllEncounters()
      .map((e) => hydrateEncounter(e).encounter);
  };

  getReadyEncounters = (): readonly IEncounter[] => {
    return this.repository
      .getEncountersByStatus(EncounterStatus.Ready)
      .map((e) => hydrateEncounter(e).encounter);
  };

  getDraftEncounters = (): readonly IEncounter[] => {
    return this.repository
      .getEncountersByStatus(EncounterStatus.Draft)
      .map((e) => hydrateEncounter(e).encounter);
  };

  updateEncounter = (
    id: string,
    input: IUpdateEncounterInput,
  ): IEncounterOperationResult => {
    const error = battlePatchError(input);
    if (error) return { success: false, error };
    return this.repository.updateEncounter(id, input);
  };

  deleteEncounter = (id: string): IEncounterOperationResult => {
    return this.repository.deleteEncounter(id);
  };

  // ===========================================================================
  // Configuration
  // ===========================================================================

  setPlayerForce = (
    encounterId: string,
    forceId: string,
  ): IEncounterOperationResult => {
    // Validate force exists
    const forceRepo = getForceRepository();
    const force = forceRepo.getForceById(forceId);
    if (!force) {
      return {
        success: false,
        error: 'Force not found',
      };
    }

    return this.repository.updateEncounter(encounterId, {
      playerForceId: forceId,
    });
  };

  setOpponentForce = (
    encounterId: string,
    forceId: string,
  ): IEncounterOperationResult => {
    // Validate force exists
    const forceRepo = getForceRepository();
    const force = forceRepo.getForceById(forceId);
    if (!force) {
      return {
        success: false,
        error: 'Force not found',
      };
    }

    return this.repository.updateEncounter(encounterId, {
      opponentForceId: forceId,
      opForConfig: undefined, // Clear OpFor config when setting explicit force
    });
  };

  clearOpponentForce = (encounterId: string): IEncounterOperationResult => {
    return this.repository.updateEncounter(encounterId, {
      opponentForceId: undefined,
    });
  };

  applyTemplate = (
    encounterId: string,
    template: ScenarioTemplateType,
  ): IEncounterOperationResult => {
    const templateDef = SCENARIO_TEMPLATES.find((t) => t.type === template);
    if (!templateDef) {
      return {
        success: false,
        error: `Unknown template: ${template}`,
      };
    }

    return this.repository.updateEncounter(encounterId, {
      mapConfig: templateDef.defaultMapConfig,
      victoryConditions: templateDef.defaultVictoryConditions,
    });
  };

  // ===========================================================================
  // Validation
  // ===========================================================================

  validateEncounter = (id: string): IEncounterValidationResult => {
    const encounter = this.getEncounter(id);
    if (!encounter) {
      return {
        valid: false,
        errors: ['Encounter not found'],
        warnings: [],
      };
    }

    return validateEncounter(encounter);
  };

  canLaunch = (id: string): boolean => {
    const validation = this.validateEncounter(id);
    return validation.valid;
  };

  // ===========================================================================
  // Launch
  // ===========================================================================

  launchEncounter = async (
    id: string,
    options: ILaunchEncounterOptions = {},
  ): Promise<IEncounterOperationResult> => {
    const encounter = this.getEncounter(id);
    if (!encounter) {
      return {
        success: false,
        error: 'Encounter not found',
      };
    }

    // Validate encounter is ready
    const validation = this.validateEncounter(id);
    if (!validation.valid) {
      return {
        success: false,
        error: `Cannot launch: ${validation.errors.join(', ')}`,
      };
    }

    // Cannot launch already launched encounters
    if (encounter.status === EncounterStatus.Launched) {
      return {
        success: false,
        error: 'Encounter is already launched',
      };
    }

    if (encounter.status === EncounterStatus.Completed) {
      return {
        success: false,
        error: 'Encounter is already completed',
      };
    }

    const linkageError =
      battlePatchError(options) ??
      battlePatchError(encounter) ??
      validateContractLaunchLinkage(options);
    if (linkageError) {
      return {
        success: false,
        error: linkageError,
      };
    }

    let source;
    try {
      source = this.repository.battleRules(
        encounter,
        normalizeLaunchId(options.campaignId),
      );
    } catch (error) {
      if (error instanceof EncounterRulesRefused)
        return { success: false, error: error.message };
      throw error;
    }

    // Build the game config and units from the encounter. Force/pilot
    // resolvers are injected so this helper stays trivially testable.
    const forceRepo = getForceRepository();
    const pilotService = getPilotService();
    const { units, errors } = buildGameUnitsFromEncounter(encounter, {
      getForceById: (forceId) => forceRepo.getForceById(forceId),
      getPilotById: (pilotId) => pilotService.getPilot(pilotId),
    });

    if (errors.length > 0) {
      return {
        success: false,
        error: `Cannot launch: ${errors.join(', ')}`,
      };
    }

    // createGameSession returns a fully-formed IGameSession with a fresh
    // uuid. The session object itself is ephemeral (no server-side store),
    // but its id is what we persist on the encounter — the UI rehydrates
    // play state from the encounter + forces, using this id as the handle.
    //
    // Per `wire-encounter-to-campaign-round-trip` Wave 5: thread campaign
    // linkage (campaignId, contractId, scenarioId) into the config so the
    // eventual `ICombatOutcome` is self-describing. The encounter id is always
    // stamped by `buildGameConfigFromEncounter`. Contract-bound launches
    // were validated above so incomplete linkage cannot produce a session.
    const config = buildGameConfigFromEncounter(encounter, {
      campaignId: source?.campaignId ?? null,
      contractId: normalizeLaunchId(options.contractId),
      scenarioId: normalizeLaunchId(options.scenarioId),
    });

    // Per `link-encounters-to-replays` PR 3: stamp the encounter snapshot
    // onto the GameCreated event payload. This is what the replay-library
    // backfill scan reads when rebuilding the manifest from disk. The raw
    // force ids come from the repository so a broken-force encounter
    // (Change A territory) still pins which force used to be assigned.
    // The `getEncounterWithRawIds` lookup is optional — older repository
    // mocks (jest fixtures predating the cascade-broken-refs PR) do not
    // implement it; in that case the meta builder falls back to the
    // hydrated `playerForce` / `opponentForce` slots which is the
    // common-case path anyway.
    const withRawIds =
      typeof this.repository.getEncounterWithRawIds === 'function'
        ? this.repository.getEncounterWithRawIds(id)
        : null;
    const encounterMeta = buildEncounterMeta(
      encounter,
      withRawIds?.rawForceIds,
    );

    // Adapt catalog/custom construction and record a detached snapshot
    // on each custom unit before GameCreated. Canonical units missing
    // from the catalog may still launch unseeded; custom units never
    // skip — missing or invalid construction fails the launch.
    let recordedUnits: readonly IGameUnit[];
    try {
      const readCustom = await resolveEncounterCustomCombatReader(
        options.readCustom,
      );
      const seededUnits = await deriveSeededGameUnits(units, readCustom);
      recordedUnits = await attachRecordedCustomCombatSnapshots(
        seededUnits,
        readCustom,
      );
    } catch (error) {
      return {
        success: false,
        error:
          error instanceof Error
            ? error.message
            : 'Cannot launch: custom construction is unavailable',
      };
    }

    const matchId = generateUUID();
    const session = createGameSession(
      source
        ? {
            ...config,
            seed: identitySeed(matchId),
            houseRules: source.rules.recorded,
          }
        : config,
      recordedUnits,
      {
        id: matchId,
        encounterMeta,
        sequencedTurns: true,
        minefields: layMinefields(
          createMinimalGrid(config.mapRadius),
          identitySeed(matchId),
          encounter.mapConfig.minefields,
        ),
      },
    );
    return this.repository.linkGameSession(id, session.id, {}, session.events);
  };

  linkGameSession = (
    id: string,
    gameSessionId: string,
    events: readonly IGameEvent[],
    options: IEncounterSessionLinkOptions = {},
  ): IEncounterOperationResult => {
    const error = encounterSessionEvidenceError(
      id,
      gameSessionId,
      events,
      false,
    );
    return error
      ? { success: false, error }
      : this.repository.linkGameSession(id, gameSessionId, options, events);
  };

  canPublishEncounter = (
    encounterId: string,
    matchId: string,
    events: readonly IGameEvent[],
  ): boolean =>
    this.repository.canPublishEncounter(encounterId, matchId, events);

  /** The published replay library cannot accept a development match,
   * even if a client replaces its opening with a published one. */
  isSoloBattle = (encounterId: string, matchId: string): boolean =>
    this.repository.hasSoloBattle(encounterId, matchId);

  completeEncounter = (
    id: string,
    gameSessionId: string,
    events: readonly IGameEvent[],
  ): IEncounterOperationResult => {
    const error = encounterSessionEvidenceError(
      id,
      gameSessionId,
      events,
      true,
    );
    return error
      ? { success: false, error }
      : this.repository.completeEncounter(id, gameSessionId, events);
  };

  // ===========================================================================
  // Cloning
  // ===========================================================================

  cloneEncounter = (id: string, newName: string): IEncounterOperationResult => {
    const encounter = this.getEncounter(id);
    if (!encounter) {
      return {
        success: false,
        error: 'Encounter not found',
      };
    }

    // Create new encounter with same settings
    const result = this.repository.createEncounter({
      name: newName,
      description: encounter.description
        ? `Cloned from ${encounter.name}`
        : undefined,
      template: encounter.template,
    });

    if (!result.success || !result.id) {
      return result;
    }

    // Copy configuration only: the new row has no session or status of the
    // source. A failed copy removes that row, so none is left half made.
    const copied = this.repository.updateEncounter(result.id, {
      playerForceId: encounter.playerForce?.forceId,
      opponentForceId: encounter.opponentForce?.forceId,
      opForConfig: encounter.opForConfig,
      mapConfig: encounter.mapConfig,
      victoryConditions: encounter.victoryConditions,
      optionalRules: encounter.optionalRules,
    });
    if (!copied.success) {
      this.repository.deleteEncounter(result.id);
      return copied;
    }

    return result;
  };
}

// =============================================================================
// Singleton Instance
// =============================================================================

const encounterServiceFactory: SingletonFactory<EncounterService> =
  createSingleton((): EncounterService => new EncounterService());

export function getEncounterService(): EncounterService {
  return encounterServiceFactory.get();
}

export function resetEncounterService(): void {
  encounterServiceFactory.reset();
  resetOrphanWarnDedup();
}
