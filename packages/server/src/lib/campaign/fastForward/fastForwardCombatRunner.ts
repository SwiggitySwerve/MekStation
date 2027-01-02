/**
 * Combat runner for the headless campaign fast-forward suites: per
 * bridged scenario, materialize through the real API handlers, build
 * combat units through the real catalog-adapted construction path,
 * resolve the battle through the real `GameEngine`, and publish the
 * derived outcome through the production combat-outcome bus.
 *
 * `campaign.bridgedEncounters`' only
 * production consumer is `launchCampaignEncounter`, a direct-call path
 * that never reaches `GameEngine`. The encounter auto-resolve hook runs
 * the complete campaign launch and publication sequence
 * (`usePreBattleLaunch.ts`: `buildPreparedBattleData` → `createLiveBattleEngine`
 * → `runToCompletion` → `deriveCombatOutcome` → `publishCombatOutcome`).
 * This runner mirrors that chain step for step, synthesizing a
 * `CampaignMissionSource` one-mission view per bridged scenario and
 * driving `materializeCampaignMissionEncounter` UNCHANGED through the
 * in-process router. Of the contract battle the scenario offered, only its
 * site is handed over, so a battle with a site is fought on the site's map,
 * in the size for the units sent: a convoy gets a smaller one than its offer.
 * Trade-off recorded: otherwise the
 * materializer stamps its own deterministic OpFor/map/victory config —
 * NOT the bridge's BV-matched `opForConfig` or scenario-derived
 * conditions — so fast-forwarded battles are campaign-linkage-faithful
 * (true `contractId`/`scenarioId` flow into the outcome) but not
 * scenario-composition-faithful. Acceptable for this capability's
 * purpose: economy/XP/maintenance invariants and the damage guard need
 * real combat with real linkage, not OpFor fidelity.
 *
 * Design D5 rule 2 ("the runner never applies outcomes directly"): this
 * module calls `deriveCombatOutcome` + `publishCombatOutcome` from the
 * lib/engine layer — NEVER from `usePreBattleLaunch.ts` (the component
 * layer) — and never writes to `campaign.pendingBattleOutcomes`. The
 * published outcome rides the production bus; the campaign store's own
 * subscription (touched by the caller, e.g. `fastForwardCampaign`)
 * enqueues it, and the NEXT `advanceDay()` applies it through
 * `postBattleProcessor` — which is where task 3.2's D9 pilot-attribution
 * fix takes effect.
 *
 * @module lib/campaign/fastForward/fastForwardCombatRunner
 */

import fs from 'node:fs';
import path from 'node:path';

import type { ICampaignBattleUnitManifestRecord } from '@/lib/campaign/battleUnitManifest';
import type { IPilotVaultPort } from '@/lib/campaign/campaignDayStores';
import type { OwnedForceMaterializationResult } from '@/lib/campaign/encounter/campaignOwnedForceMaterialization';
import type {
  FastForwardBattleRunner,
  FastForwardBridgedScenarioHandoff,
} from '@/lib/campaign/fastForward/fastForwardBattleRunner';
import type { ICampaignWithBridgeState } from '@/lib/campaign/processors/scenarioEncounterBridgeProcessor';
import type { ICampaignJournalEnvelope } from '@/lib/campaign/sync/JournalCampaignEventStore';
import type { IExpectedBranchHead } from '@/lib/events/journal/EventHistoryExpectedHead';
import type { ICampaign } from '@/types/campaign/Campaign';
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';
import type { IRosterUnitProjection } from '@/types/campaign/RosterUnitProjection';
import type { IAppliedCombatOutcome } from '@/types/combat/CombatOutcome';
import type { IEncounter } from '@/types/encounter';
import type { IForce } from '@/types/force';
import type { IGameSession } from '@/types/gameplay';
import type { IBattleLaunchLinkage } from '@/types/gameplay/GameplaySessionPort';
import type { IPilot } from '@/types/pilot';

import { publishCombatOutcome } from '@/engine/combatOutcomeBus';
import { createLiveBattleEngine } from '@/engine/createLiveBattleEngine';
import { deriveCombatOutcome } from '@/lib/battle-session/outcome/combatOutcome';
import { buildPreparedBattleData } from '@/lib/battle-session/preBattleSessionBuilder';
import { readCampaignJournalState } from '@/lib/campaign/authority/campaignRecordJournalState';
import { resolveCampaignAuthorityFromStores } from '@/lib/campaign/authority/resolveCampaignAuthorityFromStores';
import { withCampaignConditions } from '@/lib/campaign/battle/battleCondition';
import { learnSeats } from '@/lib/campaign/battle/learnSeats';
import { materializeCampaignMissionEncounter } from '@/lib/campaign/encounter/materializeCampaignMissionEncounter';
import {
  ownedForcesFromAuthority,
  requestLaunchAuthority,
} from '@/lib/campaign/encounter/requestLaunchAuthority';
import { assertSessionInflictedDamage } from '@/lib/campaign/fastForward/assertSessionInflictedDamage';
import { deriveBattleSeed } from '@/lib/campaign/fastForward/deriveBattleSeed';
import { NobodyCanDeployError } from '@/lib/campaign/fastForward/fastForwardBattleRunner';
import { withCrewSkills } from '@/lib/campaign/personnel/vehicleCrew';
import {
  type CanonicalCombatCatalogSnapshot,
  admitCampaignLaunch,
  snapshotFromNodeCatalogIndex,
} from '@/lib/campaign/readiness/canonicalCatalogAdmission';
import {
  type IUnitReadiness,
  selectUnitReadiness,
  projectReadinessAuthority,
} from '@/lib/campaign/readiness/selectUnitReadiness';
import { resolveCampaignSeed } from '@/lib/campaign/utils/campaignRng';
import { SQLiteEventJournal } from '@/lib/events/journal/SQLiteEventJournal';
import { readCampaignMigrationMarker } from '@/services/campaignPersistence/CampaignMigrationMarkerStore';
import { encounterPath } from '@/services/encounter/encounterApiPath';
import {
  completeEncounterSession,
  linkEncounterSession,
} from '@/services/encounter/encounterLifecycleClient';
import { getSQLiteService } from '@/services/persistence/SQLiteService';
import { getPilotRepository } from '@/services/pilots/PilotRepository';
import { createMission, isContract } from '@/types/campaign/Mission';
import { GameSide } from '@/types/gameplay';
import { PilotType } from '@/types/pilot';
import { isGeneratedBoard } from '@/utils/gameplay/battlefield/origin';
import { sizeOf } from '@/utils/gameplay/boardShape';
import { assertUsableBoard } from '@/utils/gameplay/importedBoard';
import { createEncounterGrid } from '@/utils/gameplay/sessionTerrain';
import { logger } from '@/utils/logger';

import { readFastForwardBattleRules } from './fastForwardBattleRules';
import { prepareFastForwardDesigns } from './fastForwardDesigns';
import { createInProcessApiFetch } from './inProcessApiRouter';

type FetchImpl = typeof fetch;

/** The campaign roster the runner reads. */
export interface IFastForwardRoster {
  readonly units: IRosterUnitProjection[];
  readonly pilots: ICampaignRosterEntry[];
}

/**
 * The live campaign the runner fights for. Every read happens when the
 * runner calls it, so each battle sees the campaign as it stands then.
 */
export interface IFastForwardCampaignStores {
  readonly getCampaign: () => ICampaign | null;
  readonly getRoster: () => IFastForwardRoster;
  readonly vault: Pick<IPilotVaultPort, 'getState'>;
  /** False when the campaign is no longer the live one. */
  readonly recordBattleUnitManifest: (
    record: ICampaignBattleUnitManifestRecord,
  ) => boolean;
}

export interface FastForwardCombatRunnerOptions {
  readonly stores: IFastForwardCampaignStores;
  /** Defaults to a fresh `createInProcessApiFetch()`. */
  readonly fetchImpl?: FetchImpl;
  readonly catalog?: CanonicalCombatCatalogSnapshot;
  /**
   * The head this run is entitled to launch from.
   *
   * Supplied by the caller rather than read here, and deliberately so:
   * a runner that read the head immediately before each battle would
   * always match it, and the comparison would be vacuous. A caller
   * driving many battles reads once and passes the same head to all of
   * them, so the gate spans the whole run and catches a campaign that
   * moved partway through it.
   *
   * Absent means ungated - the pre-10.3 behaviour, preserved
   * structurally rather than by a flag read.
   */
  readonly expectedHead?: IExpectedBranchHead;
}

/**
 * Full detail of one fast-forward battle — a superset of the narrow
 * `FastForwardBattleRunResult` shape `fastForwardCampaign`'s
 * `runBridgedScenario` callback returns. Colocated + capstone tests use
 * this to assert on the actual SQLite rows created and the resolved
 * session, rather than re-deriving them.
 */
export interface FastForwardBattleRunDetail {
  readonly matchId: string;
  readonly seed: number;
  readonly encounterId: string;
  readonly playerForceId: string;
  readonly opponentForceId: string;
  readonly session: IGameSession;
}

interface ForceApiGetResponse {
  readonly force: IForce;
}

interface EncounterApiGetResponse {
  readonly encounter: IEncounter;
}

async function readJson<T>(response: Response, context: string): Promise<T> {
  if (!response.ok) {
    throw new Error(
      `fastForwardCombatRunner: ${context} failed with status ${response.status}`,
    );
  }
  return (await response.json()) as T;
}

async function readEncounter(
  fetchImpl: FetchImpl,
  encounterId: string,
): Promise<IEncounter> {
  const response = await fetchImpl(encounterPath(encounterId));
  const payload = await readJson<EncounterApiGetResponse>(
    response,
    `GET /api/encounters/${encounterId}`,
  );
  return payload.encounter;
}

/** Reads a created force back through the router: the materializer returns only the encounter id. */
async function readForce(
  fetchImpl: FetchImpl,
  forceId: string,
): Promise<IForce> {
  const response = await fetchImpl(
    `/api/forces/${encodeURIComponent(forceId)}`,
  );
  const payload = await readJson<ForceApiGetResponse>(
    response,
    `GET /api/forces/${forceId}`,
  );
  return payload.force;
}

/**
 * Resolve "the roster units assigned to a bridged scenario's team": the
 * scenario's bridged encounter carries `playerForce.forceId` (the
 * combat team's force id — `buildEncounterFromScenario.ts:209-223`);
 * `campaign.forces.get(forceId).unitIds` names the roster-projection
 * `unitId`s assigned to that force. Intersecting against
 * `stores.getRoster().units` yields the real roster subset.
 */
function resolveTeamRoster(
  stores: IFastForwardCampaignStores,
  campaign: ICampaignWithBridgeState,
  bridged: IEncounter,
  teamForceId: string,
): readonly IRosterUnitProjection[] {
  const teamForce = campaign.forces.get(teamForceId);
  if (!teamForce) {
    throw new Error(
      `fastForwardCombatRunner: bridged encounter ${bridged.id}'s player force ${teamForceId} is not present in campaign.forces`,
    );
  }
  const memberUnitIds = new Set(teamForce.unitIds);
  const roster = stores
    .getRoster()
    .units.filter((unit) => memberUnitIds.has(unit.unitId));
  if (roster.length === 0) {
    throw new Error(
      `fastForwardCombatRunner: no roster units resolve for force ${teamForceId} (unitIds: ${teamForce.unitIds.join(', ')}) — fixture/roster linkage mismatch`,
    );
  }
  return roster;
}

/**
 * Stores every roster unit's pilot that has no row yet, because
 * `ForceService.assignPilotAndUnit` refuses an unknown pilot. The row takes the
 * id the roster already uses: injuries are rolled on the pilot's id, so a
 * random one would hurt people differently in every run.
 */
function ensureRealPilotIds(
  rosterUnits: readonly IRosterUnitProjection[],
): void {
  const repo = getPilotRepository();
  for (const { pilotId, unitId, unitName } of rosterUnits) {
    if (!pilotId || repo.exists(pilotId)) continue;
    const created = repo.create(
      {
        identity: { name: unitName },
        type: PilotType.Persistent,
        skills: { gunnery: 4, piloting: 5 },
      },
      pilotId,
    );
    if (!created.success) {
      throw new Error(
        `fastForwardCombatRunner: failed to bootstrap a real SQLite pilot for roster unit ${unitId} (pilotId ${pilotId}): ${created.error ?? 'unknown error'}`,
      );
    }
  }
}

/** Blockers that mean the campaign's records are unusable, not that a unit is unfit. */
const BROKEN_RECORD_BLOCKERS: ReadonlySet<string> = new Set([
  'readiness_authority_loading',
  'readiness_authority_unavailable',
  'unit_record_missing',
  'pilot_record_missing',
]);

/** Throws when a unit's readiness could not be read from the campaign's records. */
function assertReadinessKnown(readiness: readonly IUnitReadiness[]): void {
  const broken = readiness
    .flatMap((unit) => unit.reasons)
    .find((reason) => BROKEN_RECORD_BLOCKERS.has(reason.code));
  if (broken) throw new Error(broken.message);
}

/** The owned forces without the given units, and without slots left empty. */
function withoutUnits(
  forces: OwnedForceMaterializationResult,
  unitIds: ReadonlySet<string>,
): OwnedForceMaterializationResult {
  if (forces.kind !== 'materialized' || unitIds.size === 0) return forces;
  return {
    ...forces,
    slots: forces.slots
      .map((slot) => ({
        ...slot,
        units: slot.units.filter((unit) => !unitIds.has(unit.reference.unitId)),
      }))
      .filter((slot) => slot.units.length > 0),
  };
}

/**
 * Fight one bridged scenario end-to-end and publish the outcome.
 *
 * Returns `null` (never throws) for a `Draft`-status bridged encounter
 * with no resolvable player force — left to the runner's judgment per
 * design Open Questions, since the bridge itself could not resolve a
 * force to fight with.
 *
 * A unit the ordinary launch check blocks stays home and the rest fight.
 * Throws `NobodyCanDeployError` when that leaves none, before any write.
 *
 * Reads the LIVE campaign from `options.stores` rather than
 * accepting one as a parameter: the driver (`fastForwardCampaign`)
 * already owns subscription liveness (design D5 rule 1) and the
 * current-day campaign snapshot by the time it offers a bridged
 * scenario to this function, so re-reading the store here keeps this
 * function's signature matching `FastForwardBattleRunner` when narrowed
 * by `createFastForwardCombatRunner`.
 */
export async function runFastForwardBattle(
  handoff: FastForwardBridgedScenarioHandoff,
  options: FastForwardCombatRunnerOptions,
): Promise<FastForwardBattleRunDetail | null> {
  const { stores } = options;
  const fetchImpl = options.fetchImpl ?? createInProcessApiFetch();

  const campaign = stores.getCampaign() as ICampaignWithBridgeState | null;
  if (!campaign) {
    throw new Error(
      'fastForwardCombatRunner: no campaign loaded in the store — the caller must switchCampaign() before offering a bridged scenario to the runner',
    );
  }

  const bridged = campaign.bridgedEncounters?.[handoff.scenarioId];
  if (!bridged) {
    throw new Error(
      `fastForwardCombatRunner: scenario ${handoff.scenarioId} has no bridged encounter on the current campaign snapshot`,
    );
  }
  const teamForceId = bridged.playerForce?.forceId;
  if (!teamForceId) {
    // Draft-status bridged encounter — no resolvable force to fight
    // with. Skip rather than fabricate a force the bridge itself
    // couldn't resolve (design Open Questions).
    return null;
  }

  const mode = await resolveCampaignAuthorityFromStores(
    {
      readMarker: readCampaignMigrationMarker,
      journal: () =>
        new SQLiteEventJournal<ICampaignJournalEnvelope>(
          getSQLiteService().getDatabase(),
        ),
    },
    campaign.id,
  );
  const authority = projectReadinessAuthority(
    mode,
    mode.kind === 'journal'
      ? readCampaignJournalState(getSQLiteService().getDatabase(), campaign.id)
          .rosterUnits
      : undefined,
  );
  const readiness = resolveTeamRoster(
    stores,
    campaign,
    bridged,
    teamForceId,
  ).map((unit) =>
    selectUnitReadiness({
      unit,
      campaign,
      authority,
      pilots: stores.getRoster().pilots,
    }),
  );
  assertReadinessKnown(readiness);
  const stayingHome = new Set(
    readiness
      .filter((unit) => unit.status === 'blocked')
      .map((unit) => unit.unit.unitId),
  );
  const rosterUnits = readiness
    .map((unit) => unit.unit)
    .filter((unit) => !stayingHome.has(unit.unitId));
  if (rosterUnits.length === 0)
    throw new NobodyCanDeployError(handoff.scenarioId);
  const {
    catalog,
    assignedDesigns,
    campaignDefinitionReader,
    readCampaignDesign,
  } = prepareFastForwardDesigns(
    campaign.id,
    rosterUnits,
    options.catalog ?? snapshotFromNodeCatalogIndex(loadBundledCanonicalIndex),
    options.catalog === undefined,
  );
  const launchGate = admitCampaignLaunch({
    snapshot: { campaignId: campaign.id, catalog, assignedDesigns },
    expected: { campaignId: campaign.id },
    selectedUnits: rosterUnits,
  });
  if (!launchGate.admitted) {
    throw new Error(launchGate.blocker.message);
  }
  learnSeats(campaign.id, rosterUnits, campaign.unitMaxStates);
  // Committed rules, read before any pilot, force or encounter write.
  const houseRules = readFastForwardBattleRules(campaign.id);
  ensureRealPilotIds(rosterUnits);

  // Design D2: synthesize a one-mission view keyed by the scenario id.
  const missionId = handoff.scenarioId;
  const missionView = createMission({
    id: missionId,
    name: bridged.name,
    // Empty on purpose: `materializeCampaignMissionEncounter`'s
    // existing-encounter reuse check reads `mission.scenarioIds`, and
    // this is always a fresh materialization for a newly bridged
    // scenario — no reuse should ever trigger here.
    scenarioIds: [],
  });
  const campaignView = {
    id: campaign.id,
    name: campaign.name,
    currentDate: campaign.currentDate,
    options: campaign.options,
    missions: new Map([[missionId, missionView]]),
  };

  // 10.3: ask the authority BEFORE materializing. A refusal is relayed
  // into the materializer, whose own gate throws before its first POST,
  // so nothing is created for a launch that was never entitled to run.
  const ownedForces =
    options.expectedHead === undefined
      ? undefined
      : ownedForcesFromAuthority(
          await requestLaunchAuthority({
            campaignId: campaign.id,
            missionId,
            expectedHead: options.expectedHead,
            ...(campaign.coopSession?.matchId === undefined
              ? {}
              : { sessionId: campaign.coopSession.matchId }),
            fetchImpl,
          }),
        );

  const contract = campaign.missions.get(handoff.contractId);
  const site =
    contract && isContract(contract)
      ? contract.battles?.find(({ id }) => id === handoff.scenarioId)?.site
      : undefined;
  const materialized = await materializeCampaignMissionEncounter({
    campaign: campaignView,
    missionId,
    site,
    rosterUnits,
    readinessContext: {
      campaign,
      authority,
      pilots: stores.getRoster().pilots,
    },
    catalog,
    assignedDesigns,
    fetchImpl,
    ...(ownedForces === undefined
      ? {}
      : { ownedForces: withoutUnits(ownedForces, stayingHome) }),
  });

  // Why the battle has no map of its site, or that the map has changed.
  if (materialized.mapNote) logger.warn(materialized.mapNote);

  // Task 3.3(c): read the created forces back through the router rather
  // than trusting a narrower result shape.
  const materializedEncounter = await readEncounter(
    fetchImpl,
    materialized.encounterId,
  );
  assertUsableBoard(materializedEncounter.mapConfig);
  const playerForceId = materializedEncounter.playerForce?.forceId;
  const opponentForceId = materializedEncounter.opponentForce?.forceId;
  if (!playerForceId || !opponentForceId) {
    throw new Error(
      `fastForwardCombatRunner: materialized encounter ${materialized.encounterId} is missing an attached force (player=${playerForceId ?? 'none'}, opponent=${opponentForceId ?? 'none'})`,
    );
  }
  const [playerForce, opponentForce] = await Promise.all([
    readForce(fetchImpl, playerForceId),
    readForce(fetchImpl, opponentForceId),
  ]);

  // Task 3.3(d): real catalog-adapted construction — the same path the
  // live SP auto-resolve launch uses. Roster-linked slots resolve against
  // the admitted launch roster, so each fights as its assigned revision.
  // The vault has not read the pilots stored for this battle: the opponents
  // and those `ensureRealPilotIds` created.
  const vaultPilots: readonly IPilot[] = stores.vault.getState().pilots;
  const inVault = new Set(vaultPilots.map(({ id }) => id));
  const pilots = [
    ...vaultPilots,
    ...[...playerForce.assignments, ...opponentForce.assignments].flatMap(
      ({ pilotId }) =>
        pilotId && !inVault.has(pilotId)
          ? (getPilotRepository().getById(pilotId) ?? [])
          : [],
    ),
  ];
  const roster = stores.getRoster();
  const prepared = await buildPreparedBattleData({
    playerForce,
    opponentForce,
    pilots: withCrewSkills(
      pilots,
      roster.units,
      campaign.unitMaxStates,
      roster.pilots,
      campaign.options,
    ),
    campaignRoster: rosterUnits,
    campaignDefinitionReader,
    readCampaignDesign,
    optionalRules: materializedEncounter.optionalRules,
    aboard: materializedEncounter.mapConfig.aboard,
  });

  // Design D4: deterministic per-battle seed, keyed on the scenario's
  // stable identity — never the day the battle is fought.
  const seed = deriveBattleSeed(
    resolveCampaignSeed(campaign),
    handoff.scenarioId,
  );
  // Flags and conditions from the read-back encounter; victory stays default,
  // and so does the map unless the encounter holds a board.
  const { mapConfig, optionalRules } = materializedEncounter;
  const { board } = mapConfig;
  const engine = createLiveBattleEngine({
    seed,
    houseRules,
    optionalRules,
    environmentalConditions: mapConfig.conditions,
    minefieldSetting: mapConfig.minefields,
    preferOpenStarts: isGeneratedBoard(mapConfig),
    ...(board && {
      grid: createEncounterGrid({ ...sizeOf(board), board }),
    }),
  });

  const linkage: IBattleLaunchLinkage = {
    campaignId: bridged.campaignMeta?.campaignId ?? campaign.id,
    contractId: handoff.contractId,
    scenarioId: handoff.scenarioId,
    encounterId: materialized.encounterId,
  };

  // Task 3.3(e): resolve combat via the real engine.
  const session = engine.runToCompletion(
    prepared.playerAdapted,
    prepared.opponentAdapted,
    withCampaignConditions(
      prepared,
      campaign.unitCombatStates,
      roster.pilots,
      { campaign, crew: pilots },
      roster.units,
    ),
    linkage,
    // Captures, injuries and salvage roll on the battle's id.
    `match-${handoff.scenarioId}`,
  );

  // Derive + publish through the lib/engine layer — never through
  // `usePreBattleLaunch` (the component layer).
  const outcome = deriveCombatOutcome(session, {
    contractId: handoff.contractId,
    scenarioId: handoff.scenarioId,
  });

  // The standing damage-invariant tripwire,
  // applied unconditionally to every completed fast-forward battle
  // BEFORE it goes anywhere near the production bus.
  assertSessionInflictedDamage(session, outcome);

  // S1b: no gameplay page ever mounts for this battle, so the runner owns
  // the encounter lifecycle the page's replay persist would otherwise
  // drive. Same order as pre-battle auto-resolve (`usePreBattleLaunch.ts`):
  // link the actual session, complete it, and only then publish. The
  // materialized encounter is a fresh row, so no restart intent is sent.
  await linkEncounterSession(session, {}, fetchImpl);
  await completeEncounterSession(session, fetchImpl);

  // T1: the launch manifest lands on the campaign before the outcome, so
  // the apply can key damage by roster unit.
  if (
    !stores.recordBattleUnitManifest({
      campaignId: campaign.id,
      matchId: outcome.matchId,
      units: prepared.unitManifest,
      playerUnits: prepared.gameUnits
        .filter((unit) => unit.side === GameSide.Player)
        .map((unit) => ({
          unitId: unit.id,
          unitRef: unit.unitRef,
          pilotRef: unit.pilotRef,
        })),
      scenarioId: handoff.scenarioId,
    })
  ) {
    throw new Error(
      `fastForwardCombatRunner: could not record the launch manifest for match ${outcome.matchId} on campaign ${campaign.id}`,
    );
  }

  // No page saves this battle's match log, so the campaign holds the only copy.
  const published: IAppliedCombatOutcome = { ...outcome, onlyLogCopy: true };
  const delivered = publishCombatOutcome({
    matchId: outcome.matchId,
    outcome: published,
  });
  if (!delivered) {
    throw new Error(
      `fastForwardCombatRunner: publishCombatOutcome for match ${outcome.matchId} reached no subscriber — the campaign store's bus subscription must be live before any battle (design D5 rule 1)`,
    );
  }

  return {
    matchId: outcome.matchId,
    seed,
    encounterId: materialized.encounterId,
    playerForceId,
    opponentForceId,
    session,
  };
}

function loadBundledCanonicalIndex(): readonly { readonly id?: unknown }[] {
  const parsed = JSON.parse(
    fs.readFileSync(
      path.join(process.cwd(), 'public/data/units/battlemechs/index.json'),
      'utf8',
    ),
  ) as { units?: readonly { readonly id?: unknown }[] };
  return parsed.units ?? [];
}

/**
 * Adapt `runFastForwardBattle` to the `FastForwardBattleRunner` shape
 * `fastForwardCampaign`'s `runBridgedScenario` callback expects (task
 * 3.3: "wire the group-2 callback to the real runner").
 */
export function createFastForwardCombatRunner(
  options: FastForwardCombatRunnerOptions,
): FastForwardBattleRunner {
  return async (handoff) => {
    // A head set in the factory options wins over the driver's, every battle.
    const detail = await runFastForwardBattle(handoff, {
      ...(handoff.expectedHead === undefined
        ? {}
        : { expectedHead: handoff.expectedHead }),
      ...options,
    });
    if (!detail) {
      return null;
    }
    return { matchId: detail.matchId, seed: detail.seed };
  };
}
