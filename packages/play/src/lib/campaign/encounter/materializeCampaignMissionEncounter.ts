import type { IAssignedDesignAdmissions } from '@/lib/campaign/readiness/assignedDesignVerdict';
import type { ICampaign } from '@/types/campaign/Campaign';
import type { IContractBattle } from '@/types/campaign/ContractBattle';
import type { IRosterUnitProjection } from '@/types/campaign/RosterUnitProjection';

import { SOLO_DEPLOYMENT_MAX_UNITS } from '@/lib/campaign/battle/soloDeploymentCapacity';
import {
  isRosterPreflightFailure,
  logLaunchRosterPreflightDiagnostics,
  logMissionLaunchCommitRejected,
  logMissionLaunchCommitSucceeded,
} from '@/lib/campaign/encounter/missionLaunchCommandDiagnostics';
import {
  harmfulBattleAir,
  readAirRefusals,
} from '@/lib/campaign/readiness/airReadiness';
import {
  type CanonicalCombatCatalogSnapshot,
  admitRosterUnitSource,
} from '@/lib/campaign/readiness/canonicalCatalogAdmission';
import {
  selectUnitReadiness,
  type ISelectUnitReadinessInput,
} from '@/lib/campaign/readiness/selectUnitReadiness';
import {
  refuseCampaignLaunchArtifacts,
  type CampaignArtifactUseConsult,
  type InvalidatedCampaignArtifactRefusal,
} from '@/lib/interventions/GmCampaignArtifactUseGuard';
import { lostBattleIds } from '@/types/campaign/BattleCorrection';
import { contractBattleIds } from '@/types/campaign/Mission';
import { convoyTrucksIn } from '@/utils/gameplay/convoy/convoy';
import { logger } from '@/utils/logger';

import type { OwnedForceMaterializationResult } from './campaignOwnedForceMaterialization';
import type { MissionArrivals } from './missionArrivals';
import type { IMadeMissionMap } from './missionBoard';

import { isBattleEncounter } from '../contracts/contractBattles';
import { enemyForceName, missionBattleTerms } from './battleOpponents';
import { formatScenarioType } from './buildEncounterFromScenario';
import { ownedPlayerForceUnits } from './campaignOwnedForceMaterialization';
import {
  beginProvisionalAttempt,
  discardCreated,
  encounterExists,
  encounterFieldsUnits,
  encounterWasFought,
  syncEncounterCampaignRules,
  type FetchImpl,
  type OnSilent,
  validateExistingEncounter,
} from './materializeCampaignMissionEncounter.api';
import { rosterUnitsToForceUnits } from './materializeCampaignMissionEncounter.forceUnits';
import { assertOwnedForcesCurrent } from './materializeCampaignMissionEncounter.ownedForces';
import {
  createAssignedForceWithUnits,
  createConfiguredEncounter,
  enemyBrings,
  forceToAnswer,
  type IOpenedEncounter,
  opponentsFor,
} from './materializeCampaignMissionEncounter.rest';

type CampaignMissionSource = Pick<
  ICampaign,
  'id' | 'name' | 'currentDate' | 'missions' | 'refitOrders'
> &
  Partial<Pick<ICampaign, 'options' | 'battleCorrections' | 'coopSession'>>;

interface MaterializeInput {
  readonly campaign: CampaignMissionSource;
  readonly missionId: string;
  /** The contract battle to fight; omit for an engagement of the player's own. */
  readonly battle?: IContractBattle;
  /** The site of a battle handed over without `battle`; it gives only the map. */
  readonly site?: IContractBattle['site'];
  /** The map the player was shown; used if it is the one of this battle. */
  readonly map?: IMadeMissionMap;
  readonly rosterUnits: readonly IRosterUnitProjection[];
  /** Units of a solo battle that arrive later; omit to start all on the map. */
  readonly arrivals?: MissionArrivals;
  /**
   * The units of the battle's own lance that are fit to fight, sent or not: the
   * enemy is never weaker than they are. Omit to measure the units sent.
   */
  readonly ownLance?: readonly IRosterUnitProjection[];
  /** Current facts supplied by campaign launch adapters; omitted by legacy materialization seams. */
  readonly readinessContext?: Omit<ISelectUnitReadinessInput, 'unit'> & {
    readonly rosterUnits?: readonly IRosterUnitProjection[];
  };
  readonly catalog?: CanonicalCombatCatalogSnapshot;
  /**
   * Stored-copy verdicts read at launch for this campaign. A
   * verified copy admits an instance whose catalog listing is gone; a
   * refused read stops the launch before any write.
   */
  readonly assignedDesigns?: IAssignedDesignAdmissions;
  /** Aborted when the player who waits for a silent server has left. */
  readonly left?: AbortSignal;
  /**
   * Authoritative owned forces for both tactical slots, resolved by
   * `materializeOwnedPlayerForces` against the active branch/revision.
   * Absent on the single-player path, which keeps its flat roster.
   */
  readonly ownedForces?: OwnedForceMaterializationResult;
  /** 16.4-b consult; omit to keep callers byte-identical. */
  readonly consultArtifactUse?: CampaignArtifactUseConsult;
}

/** A page, which sends with the browser's own fetch, must show `onSilent`. */
export type MaterializeCampaignMissionEncounterInput = MaterializeInput &
  (
    | { readonly fetchImpl?: undefined; readonly onSilent: OnSilent }
    | { readonly fetchImpl: FetchImpl; readonly onSilent?: OnSilent }
  );

export interface MaterializeCampaignMissionEncounterResult extends IOpenedEncounter {
  readonly reused: boolean;
  readonly missionScenarioIds: readonly string[];
  /** Only a new, cancellable launch can be withdrawn before the campaign adopts it. */
  readonly withdraw?: () => Promise<void>;
}

const MATERIALIZER_LOG_SERVICE = 'campaign-encounter-materializer';

function assertSourceCatalogAdmission(
  rosterUnits: readonly IRosterUnitProjection[],
  catalog: CanonicalCombatCatalogSnapshot | undefined,
  assignedDesigns: IAssignedDesignAdmissions | undefined,
  campaignId: string,
): void {
  for (const unit of rosterUnits) {
    const admission = admitRosterUnitSource({
      unitSource: unit.unitSource,
      unitRef: unit.unitRef,
      sourceVersion: unit.sourceVersion,
      catalog,
      unitId: unit.unitId,
      unitName: unit.unitName,
      assignedDesigns,
      campaignId,
    });
    if (!admission.admitted) {
      throw new Error(admission.blocker.message);
    }
  }
}

function assertLaunchRoster(
  rosterUnits: readonly IRosterUnitProjection[],
): void {
  if (rosterUnits.length === 0) {
    throw new Error(
      'Mission launch requires at least one selected campaign roster unit; refusing stock fallback.',
    );
  }
  const invalidUnit = rosterUnits.find(
    (unit) => unit.readiness === 'Destroyed',
  );
  if (invalidUnit) {
    throw new Error(
      `Mission launch roster contains blocked unit ${invalidUnit.unitName}; resolve readiness before materialization.`,
    );
  }
}

export async function materializeCampaignMissionEncounter(
  input: MaterializeCampaignMissionEncounterInput & {
    readonly consultArtifactUse: CampaignArtifactUseConsult;
  },
): Promise<
  MaterializeCampaignMissionEncounterResult | InvalidatedCampaignArtifactRefusal
>;
export async function materializeCampaignMissionEncounter(
  input: MaterializeCampaignMissionEncounterInput,
): Promise<MaterializeCampaignMissionEncounterResult>;
export async function materializeCampaignMissionEncounter({
  campaign,
  missionId,
  battle,
  site,
  map,
  rosterUnits,
  arrivals,
  ownLance = [],
  readinessContext,
  catalog,
  assignedDesigns,
  fetchImpl = fetch,
  onSilent = () => undefined,
  left,
  ownedForces,
  consultArtifactUse,
}: MaterializeCampaignMissionEncounterInput): Promise<
  MaterializeCampaignMissionEncounterResult | InvalidatedCampaignArtifactRefusal
> {
  const refused = consultArtifactUse
    ? refuseCampaignLaunchArtifacts(
        consultArtifactUse,
        campaign.missions.get(missionId)?.scenarioIds ?? [],
      )
    : null;
  if (refused) return refused;
  // Both forces and their encounter belong to the same attempt.
  const { created, stopWatching } = beginProvisionalAttempt(fetchImpl, left);
  const sending = { fetchImpl, onSilent, left, created };
  try {
    assertOwnedForcesCurrent(ownedForces);
    if (readinessContext) {
      const available = new Map(
        (readinessContext.rosterUnits ?? rosterUnits).map((unit) => [
          unit.unitId,
          unit,
        ]),
      );
      const deploying =
        ownedForces?.kind === 'materialized'
          ? ownedForces.slots.flatMap((slot) =>
              slot.units.map((unit) => {
                const roster = available.get(unit.reference.unitId);
                if (!roster)
                  throw new Error(
                    'Deploying unit is missing from the campaign roster.',
                  );
                return roster;
              }),
            )
          : rosterUnits;
      const results = deploying.map((unit) =>
        selectUnitReadiness({ ...readinessContext, unit }),
      );
      const blocked = results.find((unit) => unit.status === 'blocked');
      if (blocked)
        throw new Error(
          blocked.reasons.find((reason) => reason.severity === 'blocker')
            ?.message ?? 'Unit cannot deploy.',
        );
      rosterUnits = results.map((unit) => unit.unit);
    }
    assertSourceCatalogAdmission(
      rosterUnits,
      catalog,
      assignedDesigns,
      campaign.id,
    );
    logLaunchRosterPreflightDiagnostics(campaign, missionId, rosterUnits);
    assertLaunchRoster(rosterUnits);
    const air = harmfulBattleAir(battle);
    const [barred] = await readAirRefusals(rosterUnits, air);
    if (barred) {
      const [unitId, why] = barred;
      const name = rosterUnits.find((unit) => unit.unitId === unitId)?.unitName;
      throw new Error(`${name}: ${why}`);
    }
    const mission = campaign.missions.get(missionId);
    const fought = [...contractBattleIds(mission), ...lostBattleIds(campaign)];
    // Both tactical slots field onto ONE player side (co-op D1); slot
    // attribution stays on `ownedForces.slots` for seat validation.
    const playerUnits =
      ownedForces?.kind === 'materialized'
        ? ownedPlayerForceUnits(ownedForces.slots)
        : rosterUnitsToForceUnits(rosterUnits, arrivals);
    // A battle opens its own encounter, never one that belongs to another.
    const reusable = battle
      ? battle.encounterId
        ? [battle.encounterId]
        : []
      : (mission?.scenarioIds ?? []).filter(
          (id) => !isBattleEncounter(mission, id),
        );
    for (const scenarioId of reusable) {
      if (await encounterExists(scenarioId, fetchImpl)) {
        if (await encounterWasFought(scenarioId, fought, fetchImpl)) continue;
        const validation = await validateExistingEncounter(
          scenarioId,
          fetchImpl,
        );
        if (!validation.valid) {
          logger.diagnostic({
            level: 'warn',
            service: MATERIALIZER_LOG_SERVICE,
            event: 'campaign_mission_encounter_reuse_rejected',
            message:
              'Skipped an existing campaign mission encounter that is not launch-ready.',
            entityIds: {
              campaignId: campaign.id,
              missionId,
              encounterId: scenarioId,
            },
            metadata: {
              validationErrors: validation.errors,
              validationWarnings: validation.warnings,
            },
          });
          continue;
        }
        if (!(await encounterFieldsUnits(scenarioId, playerUnits, fetchImpl))) {
          continue;
        }
        await syncEncounterCampaignRules(
          scenarioId,
          campaign.options,
          fetchImpl,
        );
        logger.diagnostic({
          level: 'info',
          service: MATERIALIZER_LOG_SERVICE,
          event: 'campaign_mission_encounter_reused',
          message: 'Reused an existing encounter for campaign mission launch.',
          entityIds: {
            campaignId: campaign.id,
            missionId,
            encounterId: scenarioId,
          },
          metadata: {
            missionScenarioIds: mission?.scenarioIds ?? [scenarioId],
          },
        });
        logMissionLaunchCommitSucceeded({
          campaign,
          missionId,
          rosterUnits,
          encounterId: scenarioId,
          reused: true,
        });
        return {
          encounterId: scenarioId,
          reused: true,
          missionScenarioIds: mission?.scenarioIds ?? [scenarioId],
        };
      }
    }

    const playerForce = await createAssignedForceWithUnits({
      campaignId: campaign.id,
      name: `${campaign.name} ${mission?.name ?? missionId} ${playerUnits.length > 4 ? 'Company' : 'Lance'}`,
      units: playerUnits,
      ...sending,
    });
    const terms =
      battle ?? missionBattleTerms(missionId, mission, campaign.currentDate);
    const { units: enemies } = await opponentsFor({
      // Forces are created before the encounter has an id to seed with. Campaign
      // plus mission is stable by then, and a true repeat launch has already
      // returned through the reuse of the existing scenario above.
      battle: terms,
      ...enemyBrings(campaign, mission, battle),
      ...(await forceToAnswer({
        campaignId: campaign.id,
        sentBV: playerForce.totalBV,
        sent: playerUnits,
        ownLance: rosterUnitsToForceUnits(ownLance),
        fetchImpl,
      })),
      // One force holds them and the trucks.
      unitLimit: SOLO_DEPLOYMENT_MAX_UNITS - convoyTrucksIn(battle).length,
      // A contract's later engagements meet other units.
      seed: battle
        ? campaign.id
        : [
            campaign.id,
            missionId,
            ...(fought.length ? [fought.length] : []),
          ].join(':'),
      air,
    });
    const encounterName = battle
      ? `${mission?.name}: ${formatScenarioType(battle.scenarioType)}`
      : (mission?.name ?? `Campaign Mission ${missionId}`);
    const { forceId: opponentForceId, aboard } =
      await createAssignedForceWithUnits({
        // The encounter tells it from other forces of that faction in a list.
        name: `${enemyForceName(terms.enemy)} (${encounterName})`,
        units: [...enemies, ...convoyTrucksIn(battle)],
        ...sending,
      });
    const { encounterId, ...note } = await createConfiguredEncounter({
      campaign,
      mission,
      name: encounterName,
      battle,
      site,
      map,
      // The employer's units need room on the map too.
      playerUnits: playerUnits.length + (battle?.allies?.length ?? 0),
      arrivals: playerForce.arrivals,
      aboard,
      playerForceId: playerForce.forceId,
      opponentForceId,
      ...sending,
    });
    left?.throwIfAborted();

    logger.diagnostic({
      level: 'info',
      service: MATERIALIZER_LOG_SERVICE,
      event: 'campaign_mission_encounter_materialized',
      message: 'Created a playable encounter for campaign mission launch.',
      entityIds: {
        campaignId: campaign.id,
        missionId,
        encounterId,
        playerForceId: playerForce.forceId,
        opponentForceId,
      },
      metadata: {
        rosterUnitCount: rosterUnits.length,
        selectedRosterUnitIds: rosterUnits.map((unit) => unit.unitId),
        missionScenarioIds: [encounterId, ...(mission?.scenarioIds ?? [])],
      },
    });
    logMissionLaunchCommitSucceeded({
      campaign,
      missionId,
      rosterUnits,
      encounterId,
      reused: false,
      playerForceId: playerForce.forceId,
      opponentForceId,
    });

    return {
      encounterId,
      reused: false,
      missionScenarioIds: [encounterId, ...(mission?.scenarioIds ?? [])],
      ...note,
      ...(left && { withdraw: () => discardCreated(created, fetchImpl) }),
    };
  } catch (error) {
    logger.diagnostic({
      level: 'error',
      service: MATERIALIZER_LOG_SERVICE,
      event: 'campaign_mission_encounter_failed',
      message: 'Failed to materialize a campaign mission encounter.',
      entityIds: { campaignId: campaign.id, missionId },
      metadata: {
        rosterUnitCount: rosterUnits.length,
      },
      error,
    });
    if (!isRosterPreflightFailure(rosterUnits)) {
      logMissionLaunchCommitRejected({
        campaign,
        missionId,
        rosterUnits,
        error,
      });
    }
    await discardCreated(created, fetchImpl);
    throw error;
  } finally {
    stopWatching();
  }
}
