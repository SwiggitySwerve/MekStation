import type { IEncounterSessionLinkOptions } from '@/services/encounter/EncounterLifecycle';
import type { IGameEvent } from '@/types/gameplay';
import type { IGameUnit } from '@/types/gameplay/GameSessionUnitTypes';

import { deriveCombatSeededGameUnits } from '@/engine/combatSeedDerivation';
import {
  attachRecordedCustomCombatSnapshots,
  type ReadCustomCombatDefinition,
} from '@/engine/InteractiveSession.recovery';
import { EncounterRulesRefused } from '@/lib/campaign/authority/encounterRules';
import { createSingleton } from '@/services/core/createSingleton';
import {
  encounterSessionEvidenceError,
  normalizeLaunchId,
  validateContractLaunchLinkage,
} from '@/services/encounter/EncounterLifecycle';
import { type IEncounterOperationResult } from '@/services/encounter/encounterOperationResult';
import {
  buildEncounterMeta,
  buildGameConfigFromEncounter,
  buildGameUnitsFromEncounter,
} from '@/services/encounter/encounterToGameSession';
import { readServerCustomCombatDefinition } from '@/services/units/serverCustomCombatDefinition';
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
import { boardOfBattle } from '@/utils/gameplay/boardShape';
import { convoyDeployRow } from '@/utils/gameplay/convoy/convoy';
import { createGameSession } from '@/utils/gameplay/gameSessionCore';
import { battlePatchError } from '@/utils/gameplay/houseRules';
import { identitySeed } from '@/utils/gameplay/identitySeed';
import { importedBoardError } from '@/utils/gameplay/importedBoard';
import { layMinefields } from '@/utils/gameplay/minefields/minefieldSetting';
import { recordedMission } from '@/utils/gameplay/objectives/missionCondition';
import { SANDBOX_ONLY } from '@/utils/gameplay/rectangleDoors';
import { createGridWithTerrain } from '@/utils/gameplay/sessionTerrain';
import { generateUUID } from '@/utils/uuid';

import { getForceRepository } from '../forces/ForceRepository';
import { getPilotService } from '../pilots/PilotService';
import {
  hydrateEncounter,
  hydrateEncounters,
  resetOrphanWarnDedup,
  type IEncounterWithForces,
} from './encounterHydration';
import {
  getEncounterRepository,
  type EncounterRepository,
} from './EncounterRepository';

/**
 * Round-trip linkage the campaign orchestrator passes when launching a
 * scenario-generated encounter. The fields are threaded onto the
 * `IGameSession.config` so `InteractiveSession.getOutcome()` can stamp the
 * resulting `ICombatOutcome` with the contract/scenario IDs the post-battle
 * processors need to advance contract status and award salvage.
 *
 * Standalone (non-campaign) encounters omit these; they default to
 * null on the config.
 */
export interface ILaunchEncounterOptions {
  readonly campaignId?: string | null;
  readonly contractId?: string | null;
  readonly scenarioId?: string | null;
  /** Reads a custom unit's construction; the saved-design library when
   * omitted. */
  readonly readCustom?: ReadCustomCombatDefinition;
}

export class EncounterService {
  private readonly repository: EncounterRepository;

  constructor() {
    this.repository = getEncounterRepository();
  }

  createEncounter = (
    input: ICreateEncounterInput,
  ): IEncounterOperationResult => {
    const error = battlePatchError(input);
    if (error) return { success: false, error };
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
    return hydrateEncounters(this.repository.getAllEncounters());
  };

  /** Applies `input`, or refuses when a force it names does not exist. */
  updateEncounter = (
    id: string,
    input: IUpdateEncounterInput,
  ): IEncounterOperationResult => {
    const board = input.mapConfig?.board;
    const error =
      battlePatchError(input) ??
      // A size without a board; a board's own size is checked with the board.
      (Object.hasOwn(input.mapConfig ?? {}, 'halfWidth')
        ? SANDBOX_ONLY
        : undefined) ??
      (board ? importedBoardError(board) : undefined);
    if (error) return { success: false, error };
    for (const forceId of [input.playerForceId, input.opponentForceId])
      if (forceId != null && !getForceRepository().exists(forceId))
        return { success: false, error: 'Force not found' };
    return this.repository.updateEncounter(id, input);
  };

  deleteEncounter = (id: string): IEncounterOperationResult => {
    return this.repository.deleteEncounter(id);
  };

  setPlayerForce = (
    encounterId: string,
    forceId: string,
  ): IEncounterOperationResult => {
    return this.updateWithForce(encounterId, forceId, {
      playerForceId: forceId,
    });
  };

  /** Sets the force together with `settings`, or neither. */
  setOpponentForce = (
    encounterId: string,
    forceId: string,
    settings: Pick<IUpdateEncounterInput, 'mapConfig'> = {},
  ): IEncounterOperationResult => {
    return this.updateWithForce(encounterId, forceId, {
      ...settings,
      opponentForceId: forceId,
      opForConfig: null, // Clear OpFor config when setting explicit force
    });
  };

  /**
   * Applies `patch`, or refuses when the force does not exist. Loading the
   * force throws when one of its designs cannot be read: stored on an
   * encounter, it would keep the encounter list from opening.
   */
  private updateWithForce(
    encounterId: string,
    forceId: string,
    patch: IUpdateEncounterInput,
  ): IEncounterOperationResult {
    if (!getForceRepository().getForceById(forceId))
      return { success: false, error: 'Force not found' };
    return this.updateEncounter(encounterId, patch);
  }

  clearOpponentForce = (encounterId: string): IEncounterOperationResult => {
    return this.repository.updateEncounter(encounterId, {
      opponentForceId: null,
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
      encounter.mapConfig.boardError ??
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

    const config = buildGameConfigFromEncounter(encounter, {
      campaignId: source?.campaignId ?? null,
      contractId: normalizeLaunchId(options.contractId),
      scenarioId: normalizeLaunchId(options.scenarioId),
    });

    // The replay-library backfill scan reads this from GameCreated.
    const encounterMeta = buildEncounterMeta(encounter, units);

    // A built-in unit missing from the catalog launches without its details;
    // a custom unit without its construction does not launch.
    let recordedUnits: readonly IGameUnit[];
    try {
      const readCustom = options.readCustom ?? readServerCustomCombatDefinition;
      const seededUnits = await deriveCombatSeededGameUnits(units, readCustom);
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
          createGridWithTerrain(boardOfBattle(config), []),
          identitySeed(matchId),
          encounter.mapConfig.minefields,
          convoyDeployRow(
            recordedMission(config.victoryConditions),
            config.mapRadius,
          ),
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

  cloneEncounter = (id: string, newName: string): IEncounterOperationResult => {
    const encounter = this.getEncounter(id);
    if (!encounter) {
      return {
        success: false,
        error: 'Encounter not found',
      };
    }

    // A copy could not carry the unreadable board and would be open ground.
    const { boardError } = encounter.mapConfig;
    if (boardError) return { success: false, error: boardError };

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

const encounterService = createSingleton(() => new EncounterService());

export function getEncounterService(): EncounterService {
  return encounterService.get();
}

export function resetEncounterService(): void {
  encounterService.reset();
  resetOrphanWarnDedup();
}
