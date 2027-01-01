import type { CreateCoopMissionMatchBody } from '@/lib/api/securitySchemas';
import type {
  CoopCompositionRejection,
  ICoopEncounterComposition,
  ICoopForceContribution,
} from '@/lib/campaign/coop/composeCoopEncounter';
import type {
  ICampaignEncounterLauncherService,
  ICampaignEncounterLaunchProgress,
} from '@/lib/campaign/encounter/launchCampaignEncounter';
import type { IExpectedBranchHead } from '@/lib/events/journal/EventHistoryExpectedHead';
import type {
  IMatchConfig,
  IMatchMeta,
} from '@/lib/multiplayer/server/IMatchStore';
import type { ICampaign } from '@/types/campaign/Campaign';
import type { IRosterUnitProjection } from '@/types/campaign/RosterUnitProjection';
import type { IEncounter } from '@/types/encounter';
import type { HiddenInformation } from '@/utils/gameplay/hiddenInformation';

import {
  ALREADY_FOUGHT,
  encountersOf,
  isSameBattle,
  openBattles,
  waitingResult,
} from '@/lib/campaign/contracts/contractBattles';
import { composeCoopEncounter } from '@/lib/campaign/coop/composeCoopEncounter';
import { readCoopCampaignToken } from '@/lib/campaign/coop/coopCampaignAuthTokenStore';
import {
  coopMissionEncounterSettings,
  coopMissionMatchConfig,
} from '@/lib/campaign/coop/coopMissionMatchConfig';
import { currentCoopMissionMatch } from '@/lib/campaign/coop/coopMissionMatchId';
import {
  createHostedEncounterApiLauncher,
  type IHostedEncounterLaunchTarget,
} from '@/lib/campaign/encounter/encounterApiLauncher';
import { launchCampaignEncounter } from '@/lib/campaign/encounter/launchCampaignEncounter';
import { assertOwnedForcesCurrent } from '@/lib/campaign/encounter/materializeCampaignMissionEncounter.ownedForces';
import { readCampaignLaunchHead } from '@/lib/campaign/encounter/readCampaignLaunchHead';
/**
 * Co-op mission launch path (CO2). Combat stays on the server: the encounter is
 * linked to a match on the authoritative `ServerMatchHost` and no second local
 * session is minted (spec "Co-op encounter runs through the existing combat
 * host").
 *
 * A fresh launch returns the `ICoopEncounterComposition` it composed, which
 * routes deploying players to the map and `command-hq` players to campaign
 * management (spec "Per-Mission Participation Choice"). A mission whose match
 * already exists is not composed or created again: it is only opened and
 * linked, and the result is a receipt without a composition.
 *
 * @module lib/campaign/coop/launchCoopMission
 */
import { resolveLaunchForces } from '@/lib/campaign/encounter/requestLaunchAuthority';
import { readLaunchAssignedDesigns } from '@/lib/campaign/readiness/assignedDesignAdmission';
import { fetchCanonicalCatalogSnapshot } from '@/lib/campaign/readiness/canonicalCatalogAdmission';
import {
  type CampaignLaunchExpectedIdentity,
  type CampaignLaunchSelectionUnit,
  type CampaignLaunchSnapshot,
  admitCampaignLaunch,
} from '@/lib/campaign/readiness/canonicalCatalogAdmission';
import {
  selectUnitReadiness,
  type ISelectUnitReadinessInput,
} from '@/lib/campaign/readiness/selectUnitReadiness';
import { lostBattleIds } from '@/types/campaign/BattleCorrection';
import { contractBattleIds } from '@/types/campaign/Mission';
import { isGeneratedBoard } from '@/utils/gameplay/battlefield/origin';

import {
  readRecordedCoopEncounter,
  type CoopMissionLaunchOperation,
} from './coopMissionLaunchAttempt';

export interface LaunchCoopMissionAdmission {
  readonly snapshot: CampaignLaunchSnapshot;
  readonly expected: CampaignLaunchExpectedIdentity;
  readonly selectedUnits?: readonly CampaignLaunchSelectionUnit[];
  readonly mission?: {
    readonly campaignId: string;
    readonly sessionId: string;
    readonly missionId: string;
    readonly expectedHead: IExpectedBranchHead;
    /** Battles the contract already counts; each one is a match of its own. */
    readonly battlesFought?: number;
    /** Battles a correction took off the campaign. */
    readonly lostBattles?: readonly string[];
    /** Hidden information, as the game master chose it for this battle. */
    readonly hidden?: HiddenInformation;
    /** The game master lets other forces arrive later in this battle. */
    readonly forcesArriveLater?: boolean;
    readonly fetchImpl?: typeof fetch;
  };
}

/** Which mission of which hosted session, and how far its contract is. */
type CoopMissionIdentity = Pick<
  NonNullable<LaunchCoopMissionAdmission['mission']>,
  'campaignId' | 'sessionId' | 'missionId' | 'battlesFought' | 'lostBattles'
>;

/** Transient receipt only: never serialized into a campaign. */
export interface ICoopMissionLaunchProgress extends ICampaignEncounterLaunchProgress {
  missionMatchId?: string;
}

// Result

/**
 * The outcome of a co-op mission launch — a discriminated union over
 * `ok`. A blocked composition (no deploying player) carries the typed
 * `CoopCompositionRejection`; a launch failure carries the encounter
 * service's error string.
 */
export type LaunchCoopMissionResult =
  | {
      readonly ok: true;
      /** The durable shared mission id; absent only on the injected legacy test seam. */
      readonly missionMatchId: string | undefined;
      /**
       * The encounter's linked session: the shared match id on the browser
       * default (hosted link); a local session only on the injected test seam.
       */
      readonly gameSessionId: string | undefined;
      /** The materialised encounter id. */
      readonly encounterId: string | undefined;
      /** The composed co-op encounter — drives map vs HQ routing. */
      readonly composition: ICoopEncounterComposition;
    }
  | {
      readonly ok: false;
      /** Set when the composition itself was rejected. */
      readonly compositionRejection?: CoopCompositionRejection;
      /** Human-readable failure reason. */
      readonly error: string;
      /** An uncertain remote response or local failure can resume the captured request. */
      readonly retryable?: boolean;
      /** The forces the server rolled for; nothing is launched yet. */
      readonly rolled?: readonly string[];
    };

// Launch

/**
 *
 * @param baseEncounter - the single-force encounter from the
 *   mission→encounter bridge (`buildEncounterFromScenario`)
 * @param contributions - one `ICoopForceContribution` per player,
 *   carrying the force and the player's `deploy` / `command-hq` choice
 * @param service - explicit service (defaults to the browser HTTP adapter)
 */
export async function launchCoopMission(
  baseEncounter: IEncounter,
  contributions: readonly ICoopForceContribution[],
  service?: ICampaignEncounterLauncherService,
  admission?: LaunchCoopMissionAdmission,
  progress?: ICoopMissionLaunchProgress,
): Promise<LaunchCoopMissionResult> {
  const deployingUnitIds = contributions.flatMap((contribution) =>
    contribution.participation === 'deploy' ? contribution.force.unitIds : [],
  );
  const selectedById = new Map(
    (admission?.selectedUnits ?? []).map((unit) => [unit.unitId, unit]),
  );
  const gate = admitCampaignLaunch({
    snapshot: admission?.snapshot,
    expected: admission?.expected ?? {
      campaignId: baseEncounter.campaignMeta?.campaignId ?? '',
    },
    selectedUnits: deployingUnitIds.map(
      (unitId) => selectedById.get(unitId) ?? { unitId, unitName: unitId },
    ),
  });
  if (!gate.admitted) {
    return { ok: false, error: gate.blocker.message };
  }

  const composed = composeCoopEncounter(baseEncounter, contributions);
  if (!composed.ok) {
    return {
      ok: false,
      compositionRejection: composed.reason,
      error: rejectionMessage(composed.reason),
    };
  }

  const mission = admission?.mission;
  let missionMatchId = progress?.missionMatchId;
  if (mission && !missionMatchId) {
    const token = readCoopCampaignToken(mission.sessionId);
    if (!token) {
      return {
        ok: false,
        error: 'Co-op campaign authorization is unavailable',
      };
    }
    const unitBootstrap = composed.composition.coopSeats.map((seat) => {
      const selected = selectedById.get(seat.unitId);
      if (!selected?.unitRef) {
        throw new Error(
          `Co-op mission unit ${seat.unitId} has no unit reference`,
        );
      }
      return {
        unitId: seat.unitId,
        unitRef: selected.unitRef,
        side: 'player' as const,
      };
    });
    const matchConfig = coopMissionMatchConfig(baseEncounter);
    const body: CreateCoopMissionMatchBody = {
      config: {
        ...matchConfig,
        ...(mission.hidden ?? { fogOfWar: false }),
        optionalRules: [...matchConfig.optionalRules],
        contractId: baseEncounter.campaignMeta?.contractId,
        scenarioId: baseEncounter.campaignMeta?.scenarioId,
        encounterId: baseEncounter.id,
      },
      layout: '1v1',
      unitBootstrap,
      coopCampaign: {
        campaignId: mission.campaignId,
        sessionId: mission.sessionId,
        missionId: mission.missionId,
        expectedHead: mission.expectedHead,
        ...(mission.forcesArriveLater && { forcesArriveLater: true as const }),
        ...(isGeneratedBoard(baseEncounter.mapConfig) && {
          onGeneratedMap: true as const,
        }),
        contributions: contributions.map((contribution) => ({
          forceId: contribution.force.id,
          choice: contribution.participation,
          unitIds: [...contribution.force.unitIds],
        })),
      },
    };
    const create = async (sent: CreateCoopMissionMatchBody) => {
      const response = await (mission.fetchImpl ?? fetch)(
        '/api/multiplayer/matches',
        {
          method: 'POST',
          signal: AbortSignal.timeout(15_000),
          headers: {
            Authorization: `Bearer ${token.wireToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(sent),
        },
      );
      const reply = (await response.json().catch(() => ({}))) as {
        readonly missionMatchId?: unknown;
        readonly rolled?: readonly string[];
        readonly code?: unknown;
        readonly error?: unknown;
      };
      return { response, reply };
    };
    let created: Awaited<ReturnType<typeof create>>;
    try {
      created = await create(body);
    } catch (error) {
      return {
        ok: false,
        ...(progress ? { retryable: true } : {}),
        error:
          error instanceof Error ? error.message : 'Mission creation failed',
      };
    }
    const { response, reply } = created;
    if (!response.ok) {
      // These refusals explain how the host can correct the setup.
      if (
        (reply.code === 'COOP_MISSION_DESIGN_UNAVAILABLE' ||
          reply.code === 'COOP_MISSION_NEEDS_GAME_MASTER') &&
        typeof reply.error === 'string'
      )
        return { ok: false, error: reply.error };
      const reason =
        typeof reply.code === 'string'
          ? reply.code
          : typeof reply.error === 'string'
            ? reply.error
            : 'Mission creation failed';
      return {
        ok: false,
        ...(progress ? { retryable: response.status >= 500 } : {}),
        error: `Mission creation refused (${response.status} ${reason})`,
      };
    }
    if (reply.rolled)
      return {
        ok: false,
        retryable: false,
        rolled: reply.rolled,
        error: 'The reinforcements have rolled. Launch the mission again.',
      };
    if (typeof reply.missionMatchId !== 'string') {
      return {
        ok: false,
        ...(progress ? { retryable: true } : {}),
        error: 'Mission creation returned no shared match id',
      };
    }
    missionMatchId = reply.missionMatchId;
    if (progress) progress.missionMatchId = missionMatchId;
  } else if (!mission && !service) {
    // The real page omits both only when no accepted head exists. An explicitly
    // injected service keeps older local-only admission tests usable without
    // granting the browser path an unauthenticated fallback.
    return {
      ok: false,
      error: 'Co-op mission creation context is unavailable',
    };
  }

  // Remote creation is deliberately first. A stale/create refusal leaves no
  // local artifact; if the local link later fails, the same page retries this
  // byte-identical payload, and a reloaded page opens the started match.
  // An injected service keeps the older local-launch test seam.
  let launcher = service;
  if (!launcher) {
    const hosted = hostedLaunchTarget(mission, missionMatchId);
    if (!hosted.ok) return { ok: false, error: hosted.error };
    launcher = createHostedEncounterApiLauncher(
      hosted.target,
      mission?.fetchImpl,
    );
  }
  const launched = await launchCampaignEncounter(
    composed.composition.encounter,
    launcher,
    progress,
  );
  if (!launched.success) {
    return {
      ok: false,
      ...(progress ? { retryable: true } : {}),
      error: launched.error ?? 'Failed to launch co-op encounter',
    };
  }
  if (!service && launched.gameSessionId !== missionMatchId) {
    // The encounter names another battle. Retrying cannot fix that.
    return {
      ok: false,
      ...(progress ? { retryable: false } : {}),
      error:
        'The encounter is linked to a different battle. Resync the campaign.',
    };
  }

  return {
    ok: true,
    missionMatchId,
    gameSessionId: launched.gameSessionId,
    encounterId: launched.encounterId,
    composition: composed.composition,
  };
}

/** A mission's match that the server already holds. */
interface IStartedCoopMission {
  readonly matchId: string;
  readonly status: IMatchMeta['status'];
  /** The settings the battle was started with. */
  readonly config: IMatchConfig;
}

/**
 * The match this mission's next battle already has on the server, asked for by
 * its deterministic id, or null when none was started, and the ids of matches
 * closed without a result. A reloaded page holds no receipt of its own launch.
 *
 * The id follows how many battles the contract counts. A battle that runs since
 * before another one was counted has the id of an earlier number, so those are
 * asked for one after another. The next match is the answer when none of them
 * is of the battle picked.
 */
async function readStartedCoopMission(
  mission: CoopMissionIdentity,
  /** Whether a match with this scenario id is of the battle picked. */
  isPicked: (scenarioId: string | null | undefined) => boolean,
  /** Matches the contract counts; under an earlier number they are not read. */
  counted: readonly string[],
): Promise<{
  readonly started: IStartedCoopMission | null;
  readonly closed: readonly string[];
}> {
  const token = readCoopCampaignToken(mission.sessionId);
  if (!token) return { started: null, closed: [] };
  const read = async (matchId: string) => {
    const response = await fetch(`/api/multiplayer/matches/${matchId}`, {
      signal: AbortSignal.timeout(15_000),
      headers: { Authorization: `Bearer ${token.wireToken}` },
    });
    if (response.status === 404) return null;
    const reply = response.ok
      ? ((await response.json()) as {
          readonly meta?: IMatchMeta;
          readonly outcome?: unknown;
        })
      : {};
    if (!reply.meta) throw new Error('The match could not be read.');
    return { meta: reply.meta, hasResult: reply.outcome !== undefined };
  };
  const battlesFought = mission.battlesFought ?? 0;
  const startedAt = async (number: number) => {
    const { matchId, match, closed } = await currentCoopMissionMatch(
      { ...mission, battlesFought: number },
      async (id) =>
        number < battlesFought && counted.includes(id) ? null : read(id),
      ({ meta, hasResult }) => meta.status === 'completed' && !hasResult,
    ).catch(() => {
      throw new Error(
        'Could not read whether this mission already started. Try again.',
      );
    });
    const receipt = match?.meta.coopMission;
    const started: IStartedCoopMission | null =
      match &&
      receipt?.campaignId === mission.campaignId &&
      receipt.sessionId === mission.sessionId &&
      receipt.missionId === mission.missionId
        ? { matchId, status: match.meta.status, config: match.meta.config }
        : null;
    return { started, closed };
  };
  const next = await startedAt(battlesFought);
  const closed = [...next.closed];
  let picked =
    next.started && isPicked(next.started.config.scenarioId)
      ? next.started
      : null;
  for (let number = battlesFought - 1; number >= 0; number--) {
    const earlier = await startedAt(number);
    closed.push(...earlier.closed);
    if (
      earlier.started?.status === 'active' &&
      isPicked(earlier.started.config.scenarioId)
    )
      picked ??= earlier.started;
  }
  return { started: picked ?? next.started, closed };
}

/** The encounter already linked to a match, if any. */
async function readLinkedEncounter(
  matchId: string,
): Promise<string | undefined> {
  const response = await fetch('/api/encounters', {
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok)
    throw new Error('Could not read the host encounter. Try again.');
  const { encounters } = (await response.json()) as {
    readonly encounters: readonly IEncounter[];
  };
  return encounters.find((entry) => entry.gameSessionId === matchId)?.id;
}

/**
 * Make the started match's encounter and link it. Catalog, readiness, forces
 * and match creation were decided when the battle started, so picks and
 * options changed since are not read. A failure is not retryable here: the
 * next attempt reads the match again, and the server keeps one encounter.
 */
async function openStartedCoopMission(
  started: IStartedCoopMission,
  mission: CoopMissionIdentity,
  encounter: IEncounter,
): ReturnType<CoopMissionLaunchOperation> {
  const { matchId, config } = started;
  const refused = (error: string) => ({
    ok: false as const,
    retryable: false,
    error,
  });
  const opened = (encounterId: string | undefined) => ({
    ok: true as const,
    encounterId,
    gameSessionId: matchId,
    missionMatchId: matchId,
  });
  if (started.status === 'completed') {
    // The link route accepts only an active match.
    const linked = await readLinkedEncounter(matchId);
    return linked
      ? opened(linked)
      : refused(
          "This mission's battle has already ended. Its result is on the campaign, or will be when you open the campaign again.",
        );
  }
  const hosted = hostedLaunchTarget(mission, matchId);
  if (!hosted.ok) return refused(hosted.error);
  const launcher = createHostedEncounterApiLauncher(hosted.target);
  let sent = false;
  const link = (id: string) => {
    sent = true;
    return launcher.launchEncounter(id, {
      campaignId: mission.campaignId,
      contractId: config.contractId,
      scenarioId: config.scenarioId,
    });
  };
  const launched = await launchCampaignEncounter(
    coopMissionEncounterSettings(config, encounter),
    { ...launcher, launchEncounter: link },
  );
  if (!launched.success)
    return refused(launched.error ?? 'Failed to launch co-op encounter');
  // An encounter already linked was not sent above. Send the link again: the
  // server changes nothing, and announces the launch if the guests missed it.
  if (!sent && launched.encounterId) {
    const again = await link(launched.encounterId);
    if (!again.success)
      return refused(again.error ?? 'Failed to launch co-op encounter');
  }
  return launched.gameSessionId === matchId
    ? opened(launched.encounterId)
    : refused(
        'The encounter is linked to a different battle. Resync the campaign.',
      );
}

/** The browser default links to the accepted match with the current GM bearer. */
function hostedLaunchTarget(
  mission: CoopMissionIdentity | undefined,
  missionMatchId: string | undefined,
):
  | { readonly ok: true; readonly target: IHostedEncounterLaunchTarget }
  | { readonly ok: false; readonly error: string } {
  if (!mission || !missionMatchId)
    return {
      ok: false,
      error: 'Co-op mission creation context is unavailable',
    };
  const token = readCoopCampaignToken(mission.sessionId);
  if (!token)
    return { ok: false, error: 'Co-op campaign authorization is unavailable' };
  return {
    ok: true,
    target: {
      missionMatchId,
      campaignId: mission.campaignId,
      sessionId: mission.sessionId,
      missionId: mission.missionId,
      wireToken: token.wireToken,
    },
  };
}

/**
 * Map a composition rejection to a clear, human-readable launch error.
 */
function rejectionMessage(reason: CoopCompositionRejection): string {
  switch (reason) {
    case 'no-deploying-player':
      return 'Co-op mission cannot launch: at least one player must deploy onto the map. A mission with both players in command HQ has no one to fight it.';
    case 'no-contributions':
      return 'Co-op mission cannot launch: no player forces were contributed.';
    case 'duplicate-unit':
      return 'Co-op mission cannot launch: the same unit was contributed by both players. A co-op campaign shares one roster, so two players can pick the same lance - each unit can only deploy once, under one owner.';
    case 'duplicate-player':
      return 'Co-op mission cannot launch: a player contributed a force more than once.';
    default: {
      const exhaustive: never = reason;
      void exhaustive;
      return 'Co-op mission cannot launch.';
    }
  }
}

/**
 * The runtime selection carries no pinned version. Take it from the roster
 * unit only when both name the same design, so a stored-copy verdict can
 * match this exact instance and nothing else.
 */
function withRosterVersion(
  unit: CampaignLaunchSelectionUnit,
  roster: IRosterUnitProjection | undefined,
): CampaignLaunchSelectionUnit {
  if (
    !roster ||
    unit.sourceVersion !== undefined ||
    roster.sourceVersion === undefined ||
    roster.unitRef !== unit.unitRef ||
    (roster.unitSource ?? 'canonical') !== (unit.unitSource ?? 'canonical')
  )
    return unit;
  return { ...unit, sourceVersion: roster.sourceVersion };
}

interface IPrepareCoopMissionLaunchInput {
  readonly campaign: ICampaign;
  readonly missionKey: string;
  readonly matchId: string;
  readonly encounter: IEncounter;
  readonly contributions: readonly ICoopForceContribution[];
  readonly selectedUnits: readonly CampaignLaunchSelectionUnit[];
  readonly roster: {
    readonly units: readonly IRosterUnitProjection[];
    readonly pilots: ISelectUnitReadinessInput['pilots'];
  };
  readonly hidden?: HiddenInformation;
  readonly forcesArriveLater?: boolean;
  /** Results the page holds that the campaign does not count yet. */
  readonly waitingResults: () => readonly {
    readonly scenarioId: string | null;
  }[];
  readonly beforeLaunch: () => void;
  readonly launch: typeof launchCoopMission;
}

/** Capture authority and selected identities once; uncertain retries reuse them. */
export async function prepareCoopMissionLaunch({
  campaign,
  missionKey,
  matchId,
  encounter,
  contributions,
  selectedUnits,
  roster,
  hidden,
  forcesArriveLater,
  waitingResults,
  beforeLaunch,
  launch,
}: IPrepareCoopMissionLaunchInput): Promise<CoopMissionLaunchOperation> {
  if (!campaign.missions.has(missionKey))
    throw new Error('The mission is no longer available. Resync the campaign.');
  const mission = campaign.missions.get(missionKey);
  const battlesFought = contractBattleIds(mission).length;
  const lostBattles = lostBattleIds(campaign);
  const identity = {
    campaignId: campaign.id,
    sessionId: matchId,
    missionId: missionKey,
    ...(battlesFought > 0 ? { battlesFought } : {}),
    ...(lostBattles.length > 0 ? { lostBattles } : {}),
  };
  const battle = openBattles(mission).find(
    ({ id }) => id === encounter.campaignMeta?.scenarioId,
  );
  const isPicked = (scenarioId: string | null | undefined) =>
    isSameBattle(mission, scenarioId, encounter.campaignMeta?.scenarioId);
  const { started, closed } = await readStartedCoopMission(
    identity,
    isPicked,
    contractBattleIds(mission),
  );
  // The match id does not name the battle, and the page saves the encounter
  // under the battle picked.
  if (started && !isPicked(started.config.scenarioId))
    return async () => ({
      ok: false as const,
      retryable: false,
      error:
        'Another battle of this contract has already started. Finish it first.',
    });
  // Another battle of the contract can run now in an encounter of its own.
  const recorded = await readRecordedCoopEncounter(
    encountersOf(mission, battle),
    undefined,
    [...contractBattleIds(mission), ...lostBattles, ...closed],
  );
  if (recorded)
    return async () => ({
      ok: true as const,
      encounterId: recorded,
      gameSessionId: undefined,
      missionMatchId: undefined,
    });
  // A started battle wins over whatever this page would send now.
  if (started)
    return () => {
      beforeLaunch();
      return openStartedCoopMission(started, identity, encounter);
    };
  const progress: ICoopMissionLaunchProgress = {};
  const catalog = await fetchCanonicalCatalogSnapshot();
  const byId = new Map(roster.units.map((unit) => [unit.unitId, unit]));
  // Composition rejects a unit contributed twice; read each one once.
  const deployingIds = new Set(
    contributions
      .filter((entry) => entry.participation === 'deploy')
      .flatMap((entry) => entry.force.unitIds),
  );
  const deploying = [...deployingIds]
    .map((unitId) => byId.get(unitId))
    .filter((unit): unit is IRosterUnitProjection => unit !== undefined);
  // Stored copies are re-read now, before any launch request or write.
  const assignedDesigns = await readLaunchAssignedDesigns(
    campaign.id,
    deploying,
  );
  const launchHead = await readCampaignLaunchHead(campaign.id);
  const ownedForces = await resolveLaunchForces({
    campaignId: campaign.id,
    missionId: missionKey,
    launchHead,
    sessionId: matchId,
  });
  assertOwnedForcesCurrent(ownedForces);
  for (const unitId of deployingIds) {
    const unit = byId.get(unitId);
    if (!unit)
      throw new Error('Deploying unit is missing from the campaign roster.');
    const readiness = selectUnitReadiness({
      unit,
      campaign,
      pilots: roster.pilots,
      authority: launchHead.readinessAuthority,
    });
    const blocker = readiness.reasons.find(
      (reason) => reason.severity === 'blocker',
    );
    if (blocker) throw new Error(blocker.message);
  }

  // Read last: a single-player battle can end while the page prepares. The
  // server knows only the results saved on its campaign.
  if (battle && waitingResult(battle, waitingResults()))
    throw new Error(ALREADY_FOUGHT);

  const revision = launchHead.kind === 'head' ? launchHead.revision : undefined;
  return () => {
    beforeLaunch();
    return launch(
      encounter,
      contributions,
      undefined,
      {
        snapshot: {
          campaignId: campaign.id,
          matchId,
          revision,
          catalog,
          assignedDesigns,
        },
        expected: { campaignId: campaign.id, matchId, revision },
        selectedUnits: selectedUnits.map((unit) =>
          withRosterVersion(unit, byId.get(unit.unitId)),
        ),
        ...(launchHead.kind === 'head'
          ? {
              mission: {
                ...identity,
                hidden,
                forcesArriveLater,
                expectedHead: {
                  branchId: launchHead.branchId,
                  revision: launchHead.revision,
                  effectiveGeneration: launchHead.effectiveGeneration,
                },
              },
            }
          : {}),
      },
      progress,
    );
  };
}
