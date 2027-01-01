/**
 * The source command pipeline for one campaign.
 *
 * command → validate → append (fsync) → acknowledge → project, in one
 * place, for campaigns whose authority is the journal.
 *
 * Whether a multiplayer session is open makes no difference here: authority
 * decides, not who is connected.
 *
 * Three properties the ordering exists to give, none of which survive
 * being rearranged for convenience:
 *
 * - **Validation runs against the projected stream, never against
 *   anything the caller supplied.** A caller that could hand in the
 *   state to validate against could authorise its own command by
 *   describing a campaign that can afford it.
 * - **The append carries the expected post-state digest**, so a command
 *   that would produce a state the source did not derive fails at the
 *   commit rather than after it.
 * - **The acknowledgement is the projection AFTER the commit**, replayed
 *   from the stream rather than assumed from the pre-state plus the
 *   events. Assuming is how a projector bug becomes invisible: the
 *   caller would be told the state the source INTENDED, which is exactly
 *   the state a broken reducer fails to produce.
 *
 * Rejections stay typed and distinct all the way out. A command refused
 * because the campaign cannot afford it, one refused because the
 * campaign's authority is blocked, and one that lost a race are three
 * different facts, and a caller that cannot tell them apart will retry
 * the ones that can never succeed.
 */

import type { CampaignAuthorityMode } from '@/lib/campaign/authority/campaignAuthorityMode';
import type {
  CampaignConflictBase,
  CampaignConflictRecoveryAction,
  CampaignConflictRefusalReason,
  ICampaignConflictHead,
} from '@/lib/campaign/authority/campaignConflictDecision';
import type { IEventHistoryStreamRef } from '@/lib/events/journal/EventHistoryBranchContract';
import type { StreamRebuildRefusal } from '@/lib/events/journal/EventHistoryCommandAdmission';
import type { IEventJournal } from '@/lib/events/journal/EventJournalContract';
import type { CampaignArtifactUseReader } from '@/lib/interventions/GmCampaignArtifactUseDurable';
import type { InvalidatedCampaignArtifactRefusal } from '@/lib/interventions/GmCampaignArtifactUseGuard';
import type { ICampaignWireViewer } from '@/lib/multiplayer/server/campaignWireScopeBoundary';
import type {
  ICampaignAuthoritativeState,
  ICampaignEvent,
  ICampaignIntent,
} from '@/types/campaign/CampaignSync';
import type {
  ISoloCampaignAccess,
  RuleReceipt,
} from '@/types/campaign/SoloCampaign';

import { diffCampaignFields } from '@/lib/campaign/authority/campaignCommandFieldSet';
import { decideCampaignConflict } from '@/lib/campaign/authority/campaignConflictDecision';
import { replayCampaignEvents } from '@/lib/campaign/sync/applyCampaignEvent';
import { freezeCampaignEvent } from '@/lib/campaign/sync/campaignEventScope';
import { projectCampaignForViewer } from '@/lib/campaign/sync/campaignViewerProjection';
import { readDurableStreamRebuild } from '@/lib/events/journal/EventHistoryDurableRebuild';
import { ROOT_EVENT_BRANCH_ID } from '@/lib/events/journal/EventJournalContract';
import { readDurableCampaignArtifactUse } from '@/lib/interventions/GmCampaignArtifactUseDurable';
import { validateCampaignIntent } from '@/lib/multiplayer/server/CampaignMatchHostIntent';
import { campaignScopeAdmits } from '@/lib/multiplayer/server/campaignWireScopeBoundary';
import { loadStarMap } from '@/lib/starmap/starMap';
import { logger } from '@/utils/logger';

import type { CampaignOfferDurabilityReason } from './campaignAcceptContractCommand';

import {
  appendControlledCampaignBatch,
  JournalCampaignEventStore,
  type ICampaignJournalEnvelope,
} from '../sync/JournalCampaignEventStore';
import {
  appendDurableAcceptContract,
  lostRaceConflict,
} from './campaignAcceptContractCommand';
import { recordFirstJournalAuthorityCommand } from './campaignAuthorityMigration';
import {
  checkCampaignCommandProjection,
  campaignWorkFingerprint,
  prepareCampaignCommand,
} from './campaignCommandProjection';
import { durableCampaignMarkerIo } from './campaignCutoverMarkerIo';
import { canAppendCampaignCommand } from './campaignHealth';
import { appendDurableHireOffer } from './campaignHireOfferCommand';
import { campaignStreamRef } from './campaignLaunchHead';
import { rewriteCampaignRecordAfterCommand } from './campaignRecordJournalState';
import { sourceRowMarketIntentContext } from './campaignSourceMarketContext';
import { soloDatabase } from './soloAuthority';
import { commitSoloHouseRules } from './soloCampaign';

/** The source owns this synchronous transaction, including its local
 * receipt. A solo command never enters the shared seat approval queue. */
export function executeSoloCampaignCommand(
  access: ISoloCampaignAccess,
  input: unknown,
): RuleReceipt {
  const db = soloDatabase();
  return db
    .transaction(() => commitSoloHouseRules(db, access, input))
    .immediate();
}

/**
 * Why a command did not commit against the head.
 *
 * The decision's own reasons, plus the one only the append can discover:
 * a race lost between the replay and the commit.
 */
export type CampaignCommandConflictReason =
  | CampaignConflictRefusalReason
  | 'lost-race';

/** Every way a command can fail to commit, kept distinguishable. */
export type CampaignCommandResult =
  | {
      readonly kind: 'committed';
      readonly events: readonly ICampaignEvent[];
      /** Projected from the stream AFTER the commit, never assumed. */
      readonly state: ICampaignAuthoritativeState;
    }
  | {
      /** The campaign cannot do this: no funds, no standing, bad target. */
      readonly kind: 'rejected';
      readonly reason: string;
    }
  | {
      /** Authority says no log is safe to write. */
      readonly kind: 'blocked';
      readonly reason: string;
      /**
       * What the caller should do next, when the block knows.
       *
       * Optional because not every block has an answer: a campaign whose
       * authority is blocked has no action a client can take. A rebuild
       * does - wait and retry - and dropping it here is what left the
       * client rendering a refusal with no recovery at all.
       */
      readonly recoveryAction?: string;
      /**
       * Where the stream head is while this block holds.
       *
       * Present on a rebuild: CHANGE spec campaign-persistence lines
       * 80-85 require PROJECTION_REBUILDING to name the active branch
       * and revision. Absent on a configuration block that has no head.
       */
      readonly activeHead?: ICampaignConflictHead;
    }
  | ({
      /**
       * The command did not commit because the head was not where it
       * needed to be; nothing was applied.
       *
       * ONE SHAPE FOR BOTH WAYS THAT HAPPENS. A command refused before
       * the append (its base was stale and its fields collided) and one
       * that lost the race at the append are different facts, and
       * `reason` keeps them apart - but both carry the current branch,
       * the current revision, and what to do next, because a client told
       * only "conflict" can do nothing but guess, and the guess it makes
       * is the blind retry task 8.3 removes.
       */
      readonly kind: 'conflict';
      readonly reason: CampaignCommandConflictReason;
      readonly head: ICampaignConflictHead;
      readonly recoveryAction: CampaignConflictRecoveryAction;
      readonly conflictingFields: readonly string[];
    } & {
      /** Present only on a lost race: the sequences the append compared. */
      readonly expectedSequence?: number;
      readonly actualSequence?: number;
    })
  | {
      /** This exact command already committed. Not an error. */
      readonly kind: 'duplicate';
      readonly commandId: string;
    }
  | {
      /**
       * The named offer is not in the contract market the persisted source
       * record holds.
       *
       * A KIND of its own, not another `rejected` reason string, because it
       * is not a rules refusal: the campaign may well be able to take this
       * contract, and the offer may well arrive a moment later when the
       * debounced whole-envelope PUT lands. A caller that could not tell
       * this apart from `insufficient-funds` would give up on the one
       * that a retry fixes and retry the one that never will.
       */
      readonly kind: 'offer-not-durable';
      readonly contractId: string;
      readonly reason: CampaignOfferDurabilityReason;
    }
  | {
      /**
       * The command committed but the stream did not replay to the state
       * the source derived. Nothing is acknowledged as successful.
       */
      readonly kind: 'divergent';
      readonly expectedDigest: string;
      readonly actualDigest: string;
    }
  /**
   * The effective branch sealed this artifact. Not `rejected`: the
   * client needs the branch and revision, not a reason string.
   */
  | InvalidatedCampaignArtifactRefusal;

/**
 * Reads whether a correction lease is rebuilding a stream's history.
 * Same signature as the durable reader, which is the default.
 */
export type CampaignRebuildReader = (
  stream: IEventHistoryStreamRef,
) => StreamRebuildRefusal | null;

export interface ICampaignCommandDeps {
  readonly journal: IEventJournal<ICampaignJournalEnvelope>;
  /** The verified recipient of a wire reply. Internal calls keep the source view. */
  readonly replyTo?: ICampaignWireViewer;
  /** Per-campaign authority. Commands run only where a log is. */
  readonly authority: CampaignAuthorityMode;
  /**
   * `rebuild` and `artifactUse` are optional overrides. Absent means the
   * DURABLE reader, so the route, which passes journal and authority only, is
   * gated; both answer null while the SQLite service is not initialized.
   */
  readonly rebuild?: CampaignRebuildReader;
  readonly artifactUse?: CampaignArtifactUseReader;
}

export interface ICampaignCommandRequest {
  readonly campaignId: string;
  readonly intent: ICampaignIntent;
  readonly authorPlayerId: string;
  /** Stable identity so a retried command commits at most once. */
  readonly commandId: string;
  readonly ts: string;
  /**
   * The journal revision the client believes it is writing against.
   *
   * Optional, and absent means "I make no claim about the head" - the
   * append's own revision guard still catches a lost race, so a caller
   * that never learned the head keeps working exactly as before. A
   * caller that DOES name one gets the field-level decision.
   */
  readonly expectedRevision?: number;
  /**
   * The client's claim about which fields this command changes.
   *
   * CHECKED, never trusted: the server derives the same set by replaying
   * the command against the base the client named, and a mismatch is
   * refused. A declaration that steered the verdict would let a client
   * describe its overwrite as disjoint and have it serialized.
   */
  readonly declaredFields?: readonly string[];
}

/**
 * Reconstruct what the caller was writing against, so the decision is
 * made over sets the SERVER derived.
 *
 * The base is replayed rather than accepted: journal revision R is the
 * first R events (sequence N lives at streamRevision N + 1), so slicing
 * there and folding gives exactly the state the client held. The
 * command's touched set is then what the intent does TO THAT BASE - not
 * what it would do to the head, which is a different command.
 *
 * A command that will not even validate against the base it names
 * touches nothing on that base. That is deliberately not a fifth refusal
 * reason: any non-empty declaration is then a mismatch and an empty one
 * is undeclared, so both land on `rebase-onto-active-head`, which is the
 * right advice for a client whose derivation is out of step.
 */
function resolveCommandBase(
  request: ICampaignCommandRequest,
  priorEvents: readonly ICampaignEvent[],
  priorState: ICampaignAuthoritativeState,
): CampaignConflictBase {
  const expected = request.expectedRevision;
  if (expected === undefined || expected === priorEvents.length) {
    return { kind: 'at-head' };
  }
  if (expected < 0 || expected > priorEvents.length) {
    return { kind: 'revision-unknown' };
  }
  const baseEvents = priorEvents.slice(0, expected);
  const baseState = replayCampaignEvents(request.campaignId, baseEvents);
  const baseValidation = validateCampaignIntent(
    request.intent,
    baseState,
    request.authorPlayerId,
    request.ts,
  );
  // Sequenced only so the derived events satisfy the event type for the
  // fold. Nothing here is appended - these numbers never leave this
  // function, and the real sequencing happens against the current head.
  const baseDerived = baseValidation.ok
    ? (baseValidation.events.map((event, index) =>
        freezeCampaignEvent({ ...event, sequence: baseEvents.length + index }),
      ) as readonly ICampaignEvent[])
    : [];
  const touchedFields = baseValidation.ok
    ? diffCampaignFields(
        baseState,
        replayCampaignEvents(request.campaignId, [
          ...baseEvents,
          ...baseDerived,
        ]),
      )
    : [];
  return {
    kind: 'reconstructed',
    touchedFields,
    interveningFields: diffCampaignFields(baseState, priorState),
    // An empty declaration is no declaration: a stale command that says
    // it changes nothing, while deriving events, has described something
    // other than itself.
    declaredFields:
      request.declaredFields === undefined ||
      request.declaredFields.length === 0
        ? null
        : request.declaredFields,
  };
}

/**
 * Report a committed command to the campaign's cutover marker.
 *
 * The rollback law has two guards, and the first one - "no journal-authority
 * command has committed" - reads a field only this call writes. Without it a
 * rollback falls through to the second guard (journal head vs imported
 * baseline), which is a real check but a DIFFERENT one: it cannot tell a
 * campaign that merely replayed its baseline apart from one whose owner has
 * been issuing commands against the journal.
 *
 * Only the FIRST command is recorded. The field is provenance, not a cursor:
 * overwriting it on every commit would make a campaign look freshly cut over
 * forever, and the pure transition refuses a second distinct id anyway.
 *
 * A marker that is absent, unreadable, or not in `journal` state is left
 * alone rather than repaired here. An absent marker means the campaign never
 * began migrating, and the durable io reads a corrupt row as absent because
 * the authority resolver has already refused such a campaign before any
 * command could reach this point.
 *
 * Never throws (F-1). This runs after the journal has taken the batch, so a
 * marker read or write that fails here is caught and logged with the
 * campaign and command ids, and the caller acknowledges the commit anyway:
 * answering an error for a batch that is durable would send the client to
 * retry something that already happened. The cost is that the stamp is
 * missing, so the next command that commits while the marker io works is
 * the one recorded as first.
 */
function recordFirstCommandOnMarker(
  campaignId: string,
  commandId: string,
): void {
  try {
    const marker = durableCampaignMarkerIo.read(campaignId);
    if (marker === null || marker.firstJournalAuthorityCommandId !== null) {
      return;
    }
    const recorded = recordFirstJournalAuthorityCommand(marker, commandId);
    if (recorded.kind !== 'ok') return;
    durableCampaignMarkerIo.write(recorded.marker);
  } catch (error) {
    logger.warn(
      `[campaign-command] cutover marker not stamped after commit campaignId=${campaignId} commandId=${commandId}`,
      error,
    );
  }
}

/**
 * Acknowledge from the stream, not from the intent. Replaying is what makes
 * a projector bug visible instead of self-confirming.
 *
 * The cutover marker is reported here because every successful append path
 * arrives here, once the journal has taken the batch.
 */
async function acknowledgeCommit(
  store: JournalCampaignEventStore,
  campaignId: string,
  commandId: string,
  events: readonly ICampaignEvent[],
  expectedDigest: string,
  viewer: ICampaignWireViewer | undefined,
): Promise<CampaignCommandResult> {
  // After the commit, deliberately: a command the journal refused is not a
  // journal-authority command, and a marker that recorded one would close
  // off a rollback on the strength of something that never happened. A
  // divergent replay below does NOT undo it - the batch is committed and
  // D10 never deletes it. A marker io failure is logged inside the call and
  // does not stop the acknowledgement below.
  recordFirstCommandOnMarker(campaignId, commandId);

  const committedEvents = await store.getEvents(campaignId, 0);
  const projected = replayCampaignEvents(campaignId, committedEvents);
  const checked = checkCampaignCommandProjection(
    projected,
    events,
    expectedDigest,
  );
  if (checked.kind !== 'committed' || !viewer || viewer.isGm) return checked;

  // Verify the complete source first. Reuse that same read for the player's
  // view so a checkpoint after a private event cannot expose its effects.
  const view = projectCampaignForViewer(campaignId, committedEvents, (scope) =>
    campaignScopeAdmits(scope, viewer),
  );
  const batch = new Set(events.map((event) => event.sequence));
  return {
    kind: 'committed',
    events: view.visible.filter((event) => batch.has(event.sequence)),
    state: view.state,
  };
}

/**
 * The answer for a command id the journal already holds: a retry only when
 * this campaign holds it, from the same author, for the same work. A batch
 * stored without a fingerprint cannot be compared by work.
 */
async function answerRepeatedCommand(
  journal: IEventJournal<ICampaignJournalEnvelope>,
  { campaignId, commandId, authorPlayerId, intent }: ICampaignCommandRequest,
): Promise<CampaignCommandResult> {
  const prior = await new JournalCampaignEventStore(journal).getCommandReceipt(
    campaignId,
    commandId,
  );
  const retry =
    prior !== null &&
    prior.events[0]?.authorPlayerId === authorPlayerId &&
    (prior.intentFingerprint === null ||
      prior.intentFingerprint === campaignWorkFingerprint(intent));
  return retry
    ? { kind: 'duplicate', commandId }
    : { kind: 'rejected', reason: 'command-id-reused' };
}

/**
 * Runs one command against the campaign's journal; on a SQLite journal a
 * committed batch also rewrites the campaign's saved record in the append's
 * transaction (AcceptContract rewrites it in its own).
 *
 * Only a journal-authority campaign is eligible. A snapshot-authority
 * campaign is NOT an error here - it simply has not migrated, and its
 * mutations still run on the pre-cutover path. Saying so explicitly
 * beats a generic refusal a caller would read as a fault.
 */
export async function executeCampaignCommand(
  deps: ICampaignCommandDeps,
  request: ICampaignCommandRequest,
): Promise<CampaignCommandResult> {
  const result = await runCampaignCommand(deps, request);
  // Every path that finds the id taken ends here, a lost race included.
  return result.kind === 'duplicate'
    ? answerRepeatedCommand(deps.journal, request)
    : result;
}

/** The command itself; `duplicate` here only says the id is taken. */
async function runCampaignCommand(
  deps: ICampaignCommandDeps,
  request: ICampaignCommandRequest,
): Promise<CampaignCommandResult> {
  if (deps.authority.kind === 'blocked') {
    return { kind: 'blocked', reason: deps.authority.reason };
  }
  if (deps.authority.kind !== 'journal') {
    return { kind: 'blocked', reason: 'campaign-not-on-journal-authority' };
  }
  // A correction lease is rebuilding this campaign's history. `blocked`
  // rather than `rejected`: the campaign may well be able to afford the
  // command, and a caller told "rejected" would give up on something
  // that succeeds the moment the rebuild lands. Refused before the
  // stream is even read, so nothing is appended to the history a
  // correction is about to replace, and nothing is queued to drain
  // afterwards. Only the rebuild is judged here; a revision the command
  // names and the fields it covers are checked below.
  const rebuilding = (deps.rebuild ?? readDurableStreamRebuild)(
    campaignStreamRef(request.campaignId),
  );
  if (rebuilding !== null) {
    return {
      kind: 'blocked',
      reason: rebuilding.code,
      // Carried, not dropped: the rebuild arm is the one block that knows
      // what to do next, and a client told only PROJECTION_REBUILDING has
      // to guess whether to wait or give up.
      recoveryAction: rebuilding.action,
      // Sourced from the lease refusal the durable reader already built
      // (rebuilding.activeHead). CHANGE spec campaign-persistence lines
      // 80-85: the refusal names the active branch and revision.
      activeHead: {
        branchId: rebuilding.activeHead.branchId,
        revision: rebuilding.activeHead.revision,
      },
    };
  }

  const store = new JournalCampaignEventStore(deps.journal);
  const priorEvents = await store.getEvents(request.campaignId, 0);
  // The state to validate against comes from the STREAM. A caller
  // supplying it could authorise its own command.
  const priorState = replayCampaignEvents(request.campaignId, priorEvents);

  // A retry of a committed command is answered before anything judges it: the
  // state it would be judged against already holds its own effect.
  if ((await deps.journal.getCommandReceipt(request.commandId)) !== null) {
    return { kind: 'duplicate', commandId: request.commandId };
  }

  // The command-based conflict decision. A refusal returns
  // here, BEFORE anything is derived or appended - which is how "SHALL
  // append nothing" is structural rather than remembered. `current` and
  // `revalidate` both fall through to the validation below, and that
  // validation runs against `priorState`: revalidating a disjoint stale
  // command against the current revision is not a separate code path, it
  // is the ordinary one.
  const head: ICampaignConflictHead = {
    branchId: ROOT_EVENT_BRANCH_ID,
    revision: priorEvents.length,
  };
  const decision = decideCampaignConflict(
    head,
    resolveCommandBase(request, priorEvents, priorState),
  );
  if (decision.kind === 'refused') {
    return {
      kind: 'conflict',
      reason: decision.reason,
      head: decision.head,
      recoveryAction: decision.recoveryAction,
      conflictingFields: decision.conflictingFields,
    };
  }

  // AcceptContract names the contract id. Every other guest intent
  // names none: AllocateSalvage carries value + recoveredUnit and no
  // matchId; HireOffer names a personnel offer, which is not a sealed
  // artifact; HirePilot, SpendFunds, AdvanceDay, and RemoveParticipant
  // name no sealed artifact. Do not invent ids.
  const namedArtifact =
    request.intent.kind === 'AcceptContract'
      ? {
          artifactKind: 'contract' as const,
          artifactId: request.intent.payload.contract.contractId,
        }
      : null;
  if (namedArtifact !== null) {
    const refused = (deps.artifactUse ?? readDurableCampaignArtifactUse)(
      campaignStreamRef(request.campaignId),
      namedArtifact,
    );
    if (refused !== null) {
      return refused;
    }
  }

  // An acceptance is authorised, and a hire priced, by the offer the SOURCE
  // holds, read under the command's own prepared transaction. Both leave the
  // shared path here because their validation input is not known until that
  // read has happened.
  const { intent } = request;
  if (intent.kind === 'AcceptContract' || intent.kind === 'HireOffer') {
    const outcome =
      intent.kind === 'AcceptContract'
        ? await appendDurableAcceptContract(
            deps.journal,
            request,
            intent,
            priorEvents,
            priorState,
          )
        : await appendDurableHireOffer(
            deps.journal,
            request,
            intent,
            priorEvents,
            priorState,
          );
    return outcome.kind === 'refused'
      ? outcome.result
      : acknowledgeCommit(
          store,
          request.campaignId,
          request.commandId,
          outcome.events,
          outcome.expectedDigest,
          deps.replyTo,
        );
  }

  const validation = validateCampaignIntent(
    request.intent,
    priorState,
    request.authorPlayerId,
    request.ts,
  );
  if (!validation.ok) {
    return { kind: 'rejected', reason: validation.reason };
  }
  if (validation.events.length === 0) {
    // A validated intent that derives nothing would append an empty
    // batch and acknowledge a commit that never happened.
    return { kind: 'rejected', reason: 'no-derived-events' };
  }

  const nextSequence = priorEvents.length;
  const sequenced = validation.events.map((event, index) =>
    freezeCampaignEvent({ ...event, sequence: nextSequence + index }),
  ) as readonly ICampaignEvent[];

  // Derived on a scratch projection so the digest describes the state
  // this batch SHOULD produce, computed before anything is written.
  const batch = prepareCampaignCommand(priorState, request, sequenced);

  // The saved record follows the command in the append's transaction, so a
  // whole-envelope save built before it is refused instead of erasing it.
  // A journey must leave the same work owing as a socket command. Read the
  // company's current standing inside the transaction, even with no host.
  const travelToSystemId =
    intent.kind === 'AdvanceDay' ? intent.payload.travelToSystemId : undefined;
  if (travelToSystemId) await loadStarMap();
  const appended = await appendControlledCampaignBatch(
    deps.journal,
    {
      ...batch,
      intentFingerprint: campaignWorkFingerprint(intent),
      travelToSystemId,
    },
    rewriteCampaignRecordAfterCommand,
    travelToSystemId
      ? {
          guard: (db) => {
            const source = sourceRowMarketIntentContext(
              request.campaignId,
              () => db,
            );
            return source.journeyClosed?.(travelToSystemId)
              ? { kind: 'refused', reason: 'system-closed' }
              : null;
          },
        }
      : {},
    canAppendCampaignCommand,
  );
  if (appended.kind === 'refused') {
    return { kind: 'rejected', reason: appended.reason };
  }
  if (appended.kind === 'sequence-conflict') {
    return lostRaceConflict(
      appended.expectedNextSequence,
      appended.actualNextSequence,
    );
  }
  if (
    appended.kind === 'command-identity-conflict' ||
    (appended.kind === 'committed' && appended.recordedBefore)
  ) {
    return { kind: 'duplicate', commandId: request.commandId };
  }
  if (appended.kind !== 'committed') {
    return { kind: 'rejected', reason: 'journal-rejected-batch' };
  }

  return acknowledgeCommit(
    store,
    request.campaignId,
    request.commandId,
    sequenced,
    batch.expectedPostStateDigest,
    deps.replyTo,
  );
}
