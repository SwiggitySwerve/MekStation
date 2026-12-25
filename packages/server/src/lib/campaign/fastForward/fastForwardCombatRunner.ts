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
 * in-process router (design D3). Trade-off recorded (D2): the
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
import { createMission } from '@/types/campaign/Mission';
import { GameSide } from '@/types/gameplay';
import { PilotType } from '@/types/pilot';

import { readFastForwardBattleRules } from './fastForwardBattleRules';
import { prepareFastForwardDesigns } from './fastForwardDesigns';
import { createInProcessApiFetch } from './inProcessApiRouter';

type FetchImpl = typeof fetch;

/** The campaign roster the runner reads and re-links to stored pilots. */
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
  readonly setRoster: (roster: IFastForwardRoster) => void;
  readonly vault: Pick<IPilotVaultPort, 'getState'>;
  /** False when the campaign is no longer the live one. */
  readonly recordBattleUnitManifest: (
    record: ICampaignBattleUnitManifestRecord,
  ) => boolean;
}

export interface FastForwardCombatRunnerOptions {
  readonly stores: IFastForwardCampaignStores;
  /** Defaults to a fresh `createInProcessApiFetch()` (design D3). */
  readonly fetchImpl?: FetchImpl;
  readonly catalog?: CanonicalCombatCatalogSnapshot;
  /**
   * The head this run is entitled to launch from (umbrella 10.3).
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

// =============================================================================
// Router read-back helpers (design D2 task 3.3(c): read created forces
// back through the router rather than trusting the materializer's own
// narrow result shape, which carries only the encounter id).
// =============================================================================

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

// =============================================================================
// Roster resolution (task 3.3(a))
// =============================================================================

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
): readonly IRosterUnitProjection[] {
  const teamForceId = bridged.playerForce?.forceId;
  if (!teamForceId) {
    return [];
  }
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
 * Ensure every roster unit's `pilotId` resolves to a real SQLite
 * `PilotRepository` row.
 *
 * Verified during authoring: `PUT /api/forces/assignments/:id` →
 * `ForceService.assignPilotAndUnit` validates the assignment body's
 * `pilotId` against `getPilotRepository().getById(pilotId)` and rejects
 * with "Pilot not found" otherwise — the fixture's roster-store pilot
 * ids (`vault-pilot-NNN`) are a Zustand-only concept with no SQLite row
 * behind them, so materialization would fail without this step.
 *
 * Creates a real pilot row through the SAME repository the assignment
 * handler reads (`getPilotRepository().create`) — the exact precedent
 * `forceMultiAssignment.real.test.ts`'s `createPersistentPilot` helper
 * uses, cited by design D3 — then renames the roster store's pilotId
 * (both the roster entry AND the roster-unit projection) from the
 * fixture's placeholder id to the real SQLite-assigned one, so every
 * downstream lookup — the materializer's assignment body, task 3.2's D9
 * pilot-attribution resolution — references the SAME id consistently.
 * Idempotent: a roster unit whose `pilotId` already resolves in SQLite
 * (a prior call already remapped it) is left untouched.
 */
function ensureRealPilotIds(
  stores: IFastForwardCampaignStores,
  rosterUnits: readonly IRosterUnitProjection[],
): readonly IRosterUnitProjection[] {
  const repo = getPilotRepository();
  const remap = new Map<string, string>();

  for (const unit of rosterUnits) {
    const pilotId = unit.pilotId;
    if (!pilotId || repo.exists(pilotId)) continue;
    const created = repo.create({
      identity: { name: unit.unitName },
      type: PilotType.Persistent,
      skills: { gunnery: 4, piloting: 5 },
    });
    if (!created.success || !created.id) {
      throw new Error(
        `fastForwardCombatRunner: failed to bootstrap a real SQLite pilot for roster unit ${unit.unitId} (fixture pilotId ${pilotId}): ${created.error ?? 'unknown error'}`,
      );
    }
    remap.set(pilotId, created.id);
  }

  if (remap.size === 0) {
    return rosterUnits;
  }

  const rosterState = stores.getRoster();
  stores.setRoster({
    pilots: rosterState.pilots.map((entry) => {
      const nextId = remap.get(entry.pilotId);
      return nextId ? { ...entry, pilotId: nextId } : entry;
    }),
    units: rosterState.units.map((unit) => {
      const nextId = unit.pilotId ? remap.get(unit.pilotId) : undefined;
      return nextId ? { ...unit, pilotId: nextId } : unit;
    }),
  });

  return rosterUnits.map((unit) => {
    const nextId = unit.pilotId ? remap.get(unit.pilotId) : undefined;
    return nextId ? { ...unit, pilotId: nextId } : unit;
  });
}

// =============================================================================
// Who deploys
// =============================================================================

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

// =============================================================================
// Runner
// =============================================================================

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
  if (!bridged.playerForce?.forceId) {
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
  const readiness = resolveTeamRoster(stores, campaign, bridged).map((unit) =>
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
  // Committed rules, read before any pilot, force or encounter write.
  const houseRules = readFastForwardBattleRules(campaign.id);
  const launchRoster = ensureRealPilotIds(stores, rosterUnits);

  // Design D2: synthesize a one-mission `CampaignMissionSource` view
  // (`Pick<ICampaign, 'id' | 'name' | 'missions'>`) keyed by the
  // scenario id, satisfied structurally without importing the
  // materializer's private type alias.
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

  const materialized = await materializeCampaignMissionEncounter({
    campaign: campaignView,
    missionId,
    rosterUnits: launchRoster,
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

  // Task 3.3(c): read the created forces back through the router rather
  // than trusting a narrower result shape.
  const materializedEncounter = await readEncounter(
    fetchImpl,
    materialized.encounterId,
  );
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
    pilots: withCrewSkills(pilots, roster.units, roster.pilots),
    campaignRoster: launchRoster,
    campaignDefinitionReader,
    readCampaignDesign,
    optionalRules: materializedEncounter.optionalRules,
  });

  // Design D4: deterministic per-battle seed, keyed on the scenario's
  // stable identity — never the day the battle is fought.
  const seed = deriveBattleSeed(
    resolveCampaignSeed(campaign),
    handoff.scenarioId,
  );
  // Flags and conditions from the read-back encounter; map and victory stay
  // default (D2).
  const { mapConfig, optionalRules } = materializedEncounter;
  const engine = createLiveBattleEngine({
    seed,
    houseRules,
    optionalRules,
    environmentalConditions: mapConfig.conditions,
    minefieldSetting: mapConfig.minefields,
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
  );

  // Task 3.3(f): derive + publish through the lib/engine layer (design
  // D5) — never through `usePreBattleLaunch` (the component layer).
  const outcome = deriveCombatOutcome(session, {
    contractId: handoff.contractId,
    scenarioId: handoff.scenarioId,
  });

  // Task 4.1: the standing damage-invariant tripwire (design D6),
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
  try {
    const parsed = JSON.parse(
      fs.readFileSync(
        path.join(process.cwd(), 'public/data/units/battlemechs/index.json'),
        'utf8',
      ),
    ) as { units?: readonly { readonly id?: unknown }[] };
    return parsed.units ?? [];
  } catch {
    return [];
  }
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
    // The driver owns the run-wide head; per-call options still win so
    // a caller can override for one battle.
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
