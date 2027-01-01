/**
 * The awaited authority checkpoint for campaign creation.
 *
 * A process restart between the acknowledgement and the first socket must not
 * leave a campaign that reports itself created and has no durable GM. So
 * creation is acknowledged only when all six authority pieces are done; a
 * stage that refuses returns `failed` with that stage and stops later work, so
 * a caller never exposes a half-built campaign as created.
 *
 * WHAT IT REUSES rather than rebuilds: the stored envelope comes from
 * `CampaignPersistenceService`, the genesis proof is the journal-native
 * cutover marker written by `campaignSourceGenesis`, the GM seat is the
 * durable membership from migration 17, and slot ownership is the force
 * claim from migration 19. This module owns the ORDER and the refusals,
 * not a second copy of any of those records.
 *
 * UNIT REFERENCES RESOLVE BEFORE THE FIRST WRITE. They are pure reads,
 * so the checkpoint resolves them right after the genesis check and
 * reports a refusal at `unit-references` before the GM seat or any
 * force claim is written. A design the campaign assignment refuses
 * therefore leaves no seat or claim behind.
 *
 * THE WRITES ARE ONE STEP, AND THE CALLER'S LAST. The seat gives its holder
 * the right to command the campaign, so it may not outlive a creation that
 * fails: the reads come first and return `commit`, which writes the seat and
 * the claims in one transaction once everything else has succeeded.
 *
 * WHY SLOT OWNERSHIP RIDES THE FORCE-CLAIM TABLE: that table is declared
 * additive-only with no foreign keys, keyed (campaign, session, mission,
 * force), and its own migration says a claim row "records who asked first
 * and never becomes a second authority" on whether the mission exists.
 * Creation-time ownership is recorded under the reserved mission id
 * below, so it can never collide with a real mission's per-mission
 * claims - a player claiming a force for mission M is a different row.
 */

import type { ICampaignCutoverMarker } from '@/lib/campaign/authority/campaignCutoverMarker';
import type {
  AssignedDesignResult,
  AssignedDesignUnit,
} from '@/types/campaign/AssignedDesign';
import type { IForce } from '@/types/campaign/Force';
import type { SerializedCampaign } from '@/types/campaign/SerializedCampaign';
import type {
  ICustomUnitRecord,
  IVersionRecord,
} from '@/types/persistence/UnitPersistence';

import {
  type IAdoptedUnitReference,
  type TacticalPlayerSlot,
  adoptRosterUnitReference,
} from './campaignAdoptedUnitReference';

/**
 * Reserved mission id for creation-time force ownership. Real mission
 * ids are uuids, so this cannot shadow one; the prefix says out loud
 * that the row belongs to creation rather than to play.
 */
export const CAMPAIGN_CREATION_MISSION_ID = 'campaign-creation';

/**
 * The reserved participant identity a tactical slot holds before a
 * person does. The placeholder is what makes the slot durable at
 * creation: without it, "this campaign has two tactical seats and slot 1
 * owns this force" is a fact that only exists once somebody connects.
 */
export function playerSlotPlaceholderId(slot: TacticalPlayerSlot): string {
  return `campaign-player-slot:${slot}`;
}

/** Creation, launch and recovery use these slots in the same order. */
export const TACTICAL_PLAYER_SLOTS: readonly TacticalPlayerSlot[] = [1, 2];
export const TACTICAL_SLOT_PLACEHOLDERS: readonly string[] =
  TACTICAL_PLAYER_SLOTS.map(playerSlotPlaceholderId);

/** The six authority pieces, in the order the requirement names them. */
export type CampaignCreationCheckpointStage =
  | 'campaign-record'
  | 'genesis-branch'
  | 'gm-membership'
  | 'force-ownership'
  | 'unit-references';

/** One committed tactical slot. `forceId` is null when nothing to own yet. */
export interface ICommittedPlayerSlot {
  readonly slot: TacticalPlayerSlot;
  readonly placeholderParticipantId: string;
  readonly forceId: string | null;
}

export type CampaignCreationCheckpointResult =
  | {
      readonly kind: 'ready';
      readonly campaignId: string;
      readonly sessionId: string;
      readonly gmParticipantId: string;
      /** `skipped` while journal authority is off - stated, not implied. */
      readonly genesisBranch: 'committed' | 'skipped';
      readonly slots: readonly ICommittedPlayerSlot[];
      readonly adoptedUnits: readonly IAdoptedUnitReference[];
      /**
       * Write the seat and the claims, all or none. Throws what stopped it, a
       * `CampaignCreationRefusedError` when somebody else holds one.
       */
      readonly commit: () => void;
    }
  | {
      readonly kind: 'failed';
      readonly stage: CampaignCreationCheckpointStage;
      readonly reason: string;
    };

/** Another identity holds the seat or a force, so the creation stops. */
export class CampaignCreationRefusedError extends Error {
  constructor(
    readonly stage: CampaignCreationCheckpointStage,
    readonly reason: string,
  ) {
    super(`Campaign creation checkpoint failed at ${stage}: ${reason}`);
  }
}

/** Narrow mirrors of the store results this checkpoint consumes. */
type BindResultLike =
  | { readonly kind: 'bound' }
  | { readonly kind: 'already-bound' }
  | { readonly kind: 'gm-seat-taken' }
  | { readonly kind: 'tactical-seats-full'; readonly limit: number }
  | { readonly kind: 'revoked' };

type ClaimResultLike =
  | { readonly kind: 'claimed' }
  | { readonly kind: 'already-held' }
  | { readonly kind: 'held-by-other'; readonly participantId: string };

type CampaignReadLike =
  | { readonly kind: 'ok'; readonly record: SerializedCampaign }
  | { readonly kind: 'not_found' }
  | { readonly kind: 'corrupt'; readonly id: string }
  | { readonly kind: 'invalid_authority'; readonly reason: string };

/**
 * Every durable write the checkpoint makes goes through a port, so the
 * ordering can be exercised against the real stores AND the refusals can
 * be provoked without contriving a database state for each one.
 *
 * The reads may be asynchronous. The writes may not: they share one
 * transaction, which a pending promise would outlive.
 */
export interface ICampaignCreationCheckpointPorts {
  readonly readCampaign: (
    campaignId: string,
  ) => CampaignReadLike | Promise<CampaignReadLike>;
  readonly readGenesisMarker: (
    campaignId: string,
  ) => ICampaignCutoverMarker | null | Promise<ICampaignCutoverMarker | null>;
  readonly bindParticipant: (input: {
    readonly campaignId: string;
    readonly sessionId: string;
    readonly participantId: string;
    readonly seat: 'gm' | 'player';
    readonly boundAt: string;
  }) => BindResultLike;
  readonly claimForce: (input: {
    readonly campaignId: string;
    readonly sessionId: string;
    readonly missionId: string;
    readonly forceId: string;
    readonly participantId: string;
    readonly claimedAt: string;
  }) => ClaimResultLike;
  /** Runs `write` in one transaction, which a throw undoes. */
  readonly atOnce: (write: () => void) => void;
  readonly resolveCustomUnit: (unitRef: string) => ICustomUnitRecord | null;
  readonly resolveCustomUnitVersion: (
    unitRef: string,
    version: number,
  ) => IVersionRecord | null;
  /** The campaign's recorded assignment, `readAssignedDesign` on the server. */
  readonly readAssignedDesign: (
    campaignId: string,
    unit: AssignedDesignUnit,
  ) => AssignedDesignResult;
}

export interface ICampaignCreationCheckpointInput {
  readonly campaignId: string;
  readonly sessionId: string;
  readonly gmParticipantId: string;
  readonly journalAuthorityEnabled: boolean;
  readonly committedAt: string;
}

function failed(
  stage: CampaignCreationCheckpointStage,
  reason: string,
): CampaignCreationCheckpointResult {
  return { kind: 'failed', stage, reason };
}

/**
 * Stage 1 - the authoritative campaign record. A campaign that is not
 * readable server-side cannot be the subject of any later commit, so
 * this both proves the record landed and supplies the envelope the
 * remaining stages read.
 */
async function readAuthoritativeCampaign(
  ports: ICampaignCreationCheckpointPorts,
  campaignId: string,
): Promise<
  | { readonly kind: 'ok'; readonly record: SerializedCampaign }
  | {
      readonly kind: 'failed';
      readonly result: CampaignCreationCheckpointResult;
    }
> {
  const read = await ports.readCampaign(campaignId);
  if (read.kind === 'ok') return read;
  return {
    kind: 'failed',
    result: failed(
      'campaign-record',
      `authoritative campaign record is ${read.kind}`,
    ),
  };
}

/**
 * Stage 2 - the genesis branch. Under journal authority the campaign's
 * lineage starts at the genesis snapshot, and the journal-native marker
 * is the durable proof it was appended. While the cutover flag is off
 * there is no branch to await, and the result says `skipped` rather than
 * claiming a commit that did not happen.
 */
async function awaitGenesisBranch(
  ports: ICampaignCreationCheckpointPorts,
  input: ICampaignCreationCheckpointInput,
): Promise<'committed' | 'skipped' | CampaignCreationCheckpointResult> {
  if (!input.journalAuthorityEnabled) return 'skipped';
  const marker = await ports.readGenesisMarker(input.campaignId);
  if (marker === null) {
    return failed('genesis-branch', 'genesis branch is not committed');
  }
  return 'committed';
}

/**
 * Slot assignment at creation: the campaign's own forces in stable id
 * order, slot 1 first. Deterministic so a restart derives the same map,
 * and deliberately modest - reassigning a force to the other player is a
 * GM command, not something creation guesses at.
 */
function deriveSlotForceIds(
  forces: ReadonlyArray<readonly [string, IForce]>,
): Record<TacticalPlayerSlot, string | null> {
  const ordered = [...forces]
    .map(([forceId]) => forceId)
    .sort((left, right) => left.localeCompare(right));
  return { 1: ordered[0] ?? null, 2: ordered[1] ?? null };
}

/**
 * Stage 4 - the two tactical player-slot placeholders, minted here.
 */
function mintPlayerSlots(
  slotForceIds: Record<TacticalPlayerSlot, string | null>,
): readonly ICommittedPlayerSlot[] {
  return TACTICAL_PLAYER_SLOTS.map((slot) => ({
    slot,
    placeholderParticipantId: playerSlotPlaceholderId(slot),
    forceId: slotForceIds[slot],
  }));
}

/**
 * Stage 5 - force ownership. Each slot that has a force claims it under
 * the reserved creation mission id. `already-held` is the placeholder's
 * own earlier claim (a retried creation), which is not an error;
 * `held-by-other` means somebody else owns that force in this session
 * and creation must not proceed as if it did not.
 */
function commitSlotOwnership(
  ports: ICampaignCreationCheckpointPorts,
  input: ICampaignCreationCheckpointInput,
  slots: readonly ICommittedPlayerSlot[],
): void {
  for (const slot of slots) {
    if (slot.forceId === null) continue;
    const claim = ports.claimForce({
      campaignId: input.campaignId,
      sessionId: input.sessionId,
      missionId: CAMPAIGN_CREATION_MISSION_ID,
      forceId: slot.forceId,
      participantId: slot.placeholderParticipantId,
      claimedAt: input.committedAt,
    });
    if (claim.kind === 'held-by-other') {
      throw new CampaignCreationRefusedError(
        'force-ownership',
        `force ${slot.forceId} is held by ${claim.participantId}`,
      );
    }
  }
}

/**
 * Stage 6 - canonical unit references. Every roster unit the campaign
 * adopted must resolve, and a custom design must resolve to its recorded
 * assignment (or, unbound, its durable record) with its construction
 * identity intact. One unresolved unit fails the whole
 * checkpoint: adopting the rest would publish a campaign whose roster
 * silently lost a player's design. Reads only; it runs before any write.
 */
function adoptUnitReferences(
  ports: ICampaignCreationCheckpointPorts,
  record: SerializedCampaign,
  adoptedAt: string,
):
  | {
      readonly kind: 'adopted';
      readonly units: readonly IAdoptedUnitReference[];
    }
  | {
      readonly kind: 'failed';
      readonly result: CampaignCreationCheckpointResult;
    } {
  const adopted: IAdoptedUnitReference[] = [];
  for (const projection of record.body.rosterProjection?.units ?? []) {
    const result = adoptRosterUnitReference({
      projection,
      adoptedAt,
      resolveCustomUnit: ports.resolveCustomUnit,
      resolveCustomUnitVersion: ports.resolveCustomUnitVersion,
      readAssignedDesign: (unit) =>
        ports.readAssignedDesign(record.campaignId, unit),
    });
    if (result.kind === 'unresolved') {
      const detail = result.message === undefined ? '' : `: ${result.message}`;
      return {
        kind: 'failed',
        result: failed(
          'unit-references',
          `roster unit ${result.unitId} is ${result.reason}${detail}`,
        ),
      };
    }
    adopted.push(result.reference);
  }
  return { kind: 'adopted', units: adopted };
}

/**
 * Read every authority piece campaign creation depends on, in order, and
 * report the stage that refused if one does. Nothing is written yet.
 *
 * The caller acknowledges creation ONLY after `commit` returned, and calls it
 * when nothing else can fail. Nothing here publishes, broadcasts or navigates -
 * a checkpoint that told anybody about the campaign before its last stage
 * landed would be the bug it exists to prevent.
 */
export async function prepareCampaignCreationCheckpoint(
  ports: ICampaignCreationCheckpointPorts,
  input: ICampaignCreationCheckpointInput,
): Promise<CampaignCreationCheckpointResult> {
  const campaign = await readAuthoritativeCampaign(ports, input.campaignId);
  if (campaign.kind === 'failed') return campaign.result;

  const genesis = await awaitGenesisBranch(ports, input);
  if (typeof genesis !== 'string') return genesis;

  // Stage 6 is read-only and resolved here so a refusal precedes every write.
  const units = adoptUnitReferences(ports, campaign.record, input.committedAt);
  if (units.kind === 'failed') return units.result;

  const slots = mintPlayerSlots(
    deriveSlotForceIds(campaign.record.body.forces),
  );

  return {
    kind: 'ready',
    campaignId: input.campaignId,
    sessionId: input.sessionId,
    gmParticipantId: input.gmParticipantId,
    genesisBranch: genesis,
    slots,
    adoptedUnits: units.units,
    commit: () =>
      ports.atOnce(() => {
        const gm = ports.bindParticipant({
          campaignId: input.campaignId,
          sessionId: input.sessionId,
          participantId: input.gmParticipantId,
          seat: 'gm',
          boundAt: input.committedAt,
        });
        if (gm.kind !== 'bound' && gm.kind !== 'already-bound') {
          throw new CampaignCreationRefusedError(
            'gm-membership',
            `gm seat refused: ${gm.kind}`,
          );
        }
        commitSlotOwnership(ports, input, slots);
      }),
  };
}
