/**
 * Campaign-linked encounter launch path
 *
 * Per `add-campaign-combat-loop` D6: when the player opens a
 * campaign-generated encounter, the launch materialises the bridged
 * `IEncounter` into the `encounter-system` SQLite repository, then
 * launches it through the existing `EncounterService.launchEncounter`
 * with campaign linkage (`campaignId`, `contractId`, `scenarioId`)
 * stamped onto the resulting `GameSession`.
 *
 * No new session-creation path: the campaign supplies the linkage
 * fields and reuses the encounter launch snapshot. The linkage fields
 * round-trip onto `IGameSession.config` (see `encounterToGameSession`)
 * so `InteractiveSession.getOutcome()` stamps the `ICombatOutcome` with
 * the contract/scenario ids the post-battle processors need.
 *
 * @module lib/campaign/encounter/launchCampaignEncounter
 */

import type { IEncounterOperationResult } from '@/services/encounter/encounterOperationResult';

import { EncounterStatus, type IEncounter } from '@/types/encounter';

// =============================================================================
// Result
// =============================================================================

/**
 * Outcome of a campaign-linked encounter launch.
 */
export interface ILaunchCampaignEncounterResult {
  /** True when a campaign-linked `GameSession` was created. */
  readonly success: boolean;
  /** The created session id, when `success` is true. */
  readonly gameSessionId?: string;
  /** The encounter id materialised in the encounter repository. */
  readonly encounterId?: string;
  /** Human-readable failure reason, when `success` is false. */
  readonly error?: string;
}

export interface ICampaignEncounterLaunchProgress {
  encounterId?: string;
}

// =============================================================================
// Service Surface (injectable for tests)
// =============================================================================

/**
 * The slice of `EncounterService` the launch path depends on. Declared
 * as an interface so tests can inject a fake without standing up the
 * SQLite repository singleton.
 */
type Awaitable<T> = T | Promise<T>;

export interface ICampaignEncounterLauncherService {
  /** Set when a create can return an encounter that is already launched. */
  readonly createMayReturnLaunched?: true;
  createEncounter(input: {
    readonly name: string;
    readonly description?: string;
  }): Awaitable<IEncounterOperationResult>;
  updateEncounter(
    id: string,
    input: {
      readonly mapConfig?: IEncounter['mapConfig'];
      readonly victoryConditions?: IEncounter['victoryConditions'];
      readonly opForConfig?: IEncounter['opForConfig'];
      readonly optionalRules?: readonly string[];
    },
  ): Awaitable<IEncounterOperationResult>;
  setPlayerForce(
    encounterId: string,
    forceId: string,
  ): Awaitable<IEncounterOperationResult>;
  launchEncounter(
    id: string,
    options?: {
      readonly campaignId?: string | null;
      readonly contractId?: string | null;
      readonly scenarioId?: string | null;
    },
  ): Awaitable<IEncounterOperationResult>;
  getEncounter(id: string): Awaitable<IEncounter | null>;
}

// =============================================================================
// Launch Path
// =============================================================================

/**
 * Launch a campaign-generated encounter into a campaign-linked
 * `GameSession`.
 *
 * The bridged encounter lives on the campaign snapshot
 * (`campaign.bridgedEncounters`). To play it, this function:
 *   1. materialises the encounter into the `encounter-system`
 *      repository (the canonical launch surface), copying map config,
 *      victory conditions, OpFor config, and the player force;
 *   2. launches it through `EncounterService.launchEncounter` with the
 *      encounter's `campaignMeta` threaded in as launch linkage.
 *
 * The resulting `GameSession` carries `campaignId`, `contractId`, and
 * `scenarioId` on its config — the existing `Session Carries Campaign
 * Linkage` contract of `game-session-management`.
 *
 * @param encounter - the bridged campaign-generated encounter
 * @param service - explicit server service or browser HTTP adapter
 */
export async function launchCampaignEncounter(
  encounter: IEncounter,
  service: ICampaignEncounterLauncherService,
  progress?: ICampaignEncounterLaunchProgress,
): Promise<ILaunchCampaignEncounterResult> {
  const meta = encounter.campaignMeta;
  if (!meta) {
    return {
      success: false,
      error: 'Encounter has no campaign linkage (campaignMeta missing)',
    };
  }

  const tracked = progress ?? {};
  // A create that can return a launched encounter is read like a retry's.
  if (service.createMayReturnLaunched && !tracked.encounterId) {
    const created = await createRepoEncounter(encounter, service);
    if (!created.success) return { success: false, error: created.error };
    tracked.encounterId = created.id;
  }

  if (tracked.encounterId) {
    const existing = await service.getEncounter(tracked.encounterId);
    if (!existing)
      return {
        success: false,
        encounterId: tracked.encounterId,
        error:
          'The pending encounter is unavailable. Resync the campaign before retrying.',
      };
    if (
      (existing.status === EncounterStatus.Launched ||
        existing.status === EncounterStatus.Completed) &&
      existing.gameSessionId
    ) {
      return {
        success: true,
        encounterId: existing.id,
        gameSessionId: existing.gameSessionId,
      };
    }
  }
  const configured = await configureCampaignEncounter(
    encounter,
    service,
    tracked,
  );
  if (!configured.success || !configured.id) {
    return {
      success: false,
      ...(configured.id ? { encounterId: configured.id } : {}),
      error: configured.error,
    };
  }
  const repoEncounterId = configured.id;

  const launched = await service.launchEncounter(repoEncounterId, {
    campaignId: meta.campaignId,
    contractId: meta.contractId,
    scenarioId: meta.scenarioId,
  });
  if (!launched.success) {
    return {
      success: false,
      encounterId: repoEncounterId,
      error: launched.error ?? 'Failed to launch encounter',
    };
  }

  const launchedEncounter = await service.getEncounter(repoEncounterId);
  return {
    success: true,
    encounterId: repoEncounterId,
    gameSessionId: launchedEncounter?.gameSessionId,
  };
}

/** Step 1: the repository encounter, or why there is none. */
async function createRepoEncounter(
  encounter: IEncounter,
  service: ICampaignEncounterLauncherService,
): Promise<IEncounterOperationResult> {
  const created = await service.createEncounter({
    name: encounter.name,
    description: encounter.description,
  });
  return created.success && created.id
    ? created
    : { success: false, error: created.error ?? 'Failed to create encounter' };
}

/** Materialization is separate from session launch so each failure keeps its id. */
async function configureCampaignEncounter(
  encounter: IEncounter,
  service: ICampaignEncounterLauncherService,
  progress: ICampaignEncounterLaunchProgress,
): Promise<IEncounterOperationResult> {
  const created = progress.encounterId
    ? { success: true, id: progress.encounterId }
    : await createRepoEncounter(encounter, service);
  if (!created.success || !created.id) return created;
  const repoEncounterId = created.id;
  progress.encounterId = repoEncounterId;

  // 2. Copy the generated configuration onto the repository encounter.
  const configResult = await service.updateEncounter(repoEncounterId, {
    mapConfig: encounter.mapConfig,
    victoryConditions: encounter.victoryConditions,
    opForConfig: encounter.opForConfig,
    optionalRules: encounter.optionalRules,
  });
  if (!configResult.success) {
    return {
      success: false,
      id: repoEncounterId,
      error: configResult.error ?? 'Failed to configure encounter',
    };
  }

  // 3. Attach the player force when the bridge resolved one.
  if (encounter.playerForce?.forceId) {
    const forceResult = await service.setPlayerForce(
      repoEncounterId,
      encounter.playerForce.forceId,
    );
    if (!forceResult.success) {
      return {
        success: false,
        id: repoEncounterId,
        error: forceResult.error ?? 'Failed to set player force',
      };
    }
  }

  return { success: true, id: repoEncounterId };
}
