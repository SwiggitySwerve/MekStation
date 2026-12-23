/**
 * Multiplayer Transport Protocol
 *
 * Wave 1 of Phase 4 (multiplayer foundation). Defines the wire-level
 * envelopes exchanged between the WebSocket server (`ServerMatchHost`)
 * and any client (`packages/play/src/lib/multiplayer/client.ts`). Every message is
 * JSON-encoded and validated through the zod schemas exported below.
 *
 * Why discriminated unions: zod's `discriminatedUnion` keeps the parse
 * step O(1) on the `kind` field and produces excellent inference for
 * downstream consumers (no manual narrowing required).
 *
 * Stability contract:
 *   - `kind`, `matchId`, and `ts` (ISO timestamp) are present on EVERY
 *     envelope so any router/observability layer can correlate without
 *     parsing the payload.
 *   - The unions are *open for extension* (Wave 3b will add lobby
 *     intents, Wave 4 will add reconnect-resume framing). Adding a new
 *     variant is a non-breaking change for older clients only if the
 *     server keeps emitting the variants the older client already knows.
 */

import { z } from 'zod';

import {
  CampaignEventEnvelopeSchema,
  CampaignIntentSchema,
  rosterUnitSchema,
} from '@/types/campaign/campaignSyncSchemas';
import { sharedRulesIntentSchema } from '@/types/campaign/SharedBattleRules';
import { GameSide } from '@/types/gameplay/GameSessionCoreTypes';
import { UNIT_ORDERS } from '@/types/gameplay/GameSessionMovementEvents';
import { SUPPORTED_PHYSICAL_ATTACK_TYPES } from '@/utils/gameplay/physicalAttacks/types';

import {
  CampaignGrantAckSchema,
  CampaignGrantDeliverySchema,
  CampaignGrantJoinSchema,
  CampaignGrantRebaselineSchema,
  CampaignGrantSnapshotSchema,
} from './CampaignGrantProtocol';
import { MatchSeatSchema } from './Lobby';
import { MATCH_STATUSES } from './MatchStatus';

export {
  CampaignGrantAckSchema,
  CampaignGrantDeliveryCursorSchema,
  CampaignGrantDeliveryItemSchema,
  CampaignGrantDeliverySchema,
  CampaignGrantEpochBaselineSchema,
  CampaignGrantJoinSchema,
  CampaignGrantProjectedEventSchema,
  CampaignGrantRebaselineSchema,
  CampaignGrantSnapshotSchema,
} from './CampaignGrantProtocol';
export type {
  ICampaignGrantAck,
  ICampaignGrantDelivery,
  ICampaignGrantDeliveryCursor,
  ICampaignGrantDeliveryItemWire,
  ICampaignGrantEpochBaseline,
  ICampaignGrantJoin,
  ICampaignGrantProjectedEventWire,
  ICampaignGrantRebaseline,
  ICampaignGrantSnapshot,
} from './CampaignGrantProtocol';

// =============================================================================
// Shared envelope fragments
// =============================================================================

/**
 * Every envelope carries `kind`, `matchId`, and `ts`. The base schema is
 * a `z.object` factory so each discriminated variant can `.merge()` it
 * without losing literal narrowing on `kind`.
 */
const matchIdSchema = z.string().min(1);
const tsSchema = z.string().min(1); // ISO-8601 timestamp; we don't validate format strictly here
// Opaque per viewer and immutable branch. Never an authority revision.
const streamGenerationSchema = z.string().regex(/^[0-9a-f]{32}$/);

// =============================================================================
// Client -> Server messages
// =============================================================================

/**
 * SessionJoin — first message a client sends after the WebSocket opens.
 * Server uses it to authenticate the player against the match's
 * participants list and to start replay streaming.
 *
 * `lastSeq` is optional in Wave 1 and used by Wave 4 (reconnect): if
 * provided, the server streams events strictly AFTER `lastSeq`. If
 * omitted, the server streams from sequence 0.
 */
export const SessionJoinSchema = z.object({
  kind: z.literal('SessionJoin'),
  matchId: matchIdSchema,
  ts: tsSchema,
  playerId: z.string().min(1),
  token: z.string().min(1),
  /** The generation to which this client's delivery cursor belongs. */
  streamGeneration: streamGenerationSchema.optional(),
  /** Absent old tabs support only historical producer-rules version 1. */
  replayFidelityReaderMaxVersion: z.number().int().positive().optional(),
  lastSeq: z.number().int().nonnegative().optional(),
  /**
   * The client's own delivery cursor - the last `deliverySequence` it
   * holds with NOTHING MISSING BEFORE IT.
   *
   * Contiguous, not high-water, and the distinction is the whole reason
   * this field can describe a loss at all. The server resumes the
   * viewer's stream at the frame that FOLLOWS this number - the first
   * one the viewer lacks, not the one after that
   * (`ViewerDeliveryCursors.firstMissedAuthoritySequence` returns the
   * start, and `ServerMatchHost.handleSessionJoin` passes it through
   * unadvanced). A client that quoted the highest frame it had SEEN
   * would be asking for the tail after its own gap, excluding the lost
   * frame from the replay fetched to recover it.
   *
   * WHAT "NOTHING MISSING" IS WORTH, exactly, because the sender can
   * only claim what it can establish:
   *
   *   - a frame that arrived one step after the cursor advances it;
   *   - a hole pins it, and no later run of contiguous frames may move
   *     it past that hole;
   *   - it un-pins only when a replay answering that hole reports a
   *     `ReplayEnd.toDeliverySequence` at or beyond the revealing
   *     frame's delivery number, falling back to `ReplayEnd.toSeq`
   *     vs that frame's authority sequence on old servers;
   *   - a reconnect keeps the cursor: the server does not renumber a
   *     reconnecting viewer's stream, so it still indexes the same
   *     record.
   *
   * The one thing it does NOT promise is content the server itself can
   * no longer supply: when the delivery record is gone (a restart), the
   * server falls back to `lastSeq` and neither side can do better.
   *
   * Preferred over `lastSeq` when the server still holds that viewer's
   * delivery record, because it is the only cursor a client can quote
   * once the authority sequence stops being sent to it.
   */
  deliveryCursor: z.number().int().nonnegative().optional(),
});
export type ISessionJoin = z.infer<typeof SessionJoinSchema>;

/**
 * DeliveryAck - a participant's receipt for the highest contiguous
 * viewer-delivery sequence whose projected event reducer completed.
 *
 * The acknowledgement is intentionally delivery-space only: player
 * projections never need to expose an authority sequence to resume.
 */
export const DeliveryAckSchema = z.object({
  kind: z.literal('DeliveryAck'),
  matchId: matchIdSchema,
  ts: tsSchema,
  deliverySequence: z.number().int().nonnegative(),
  streamGeneration: streamGenerationSchema.optional(),
});
export type IDeliveryAck = z.infer<typeof DeliveryAckSchema>;

/**
 * Intent — a player's request to mutate the engine. The server validates
 * (out-of-phase, wrong side, unknown unit, etc.) and either applies +
 * broadcasts the resulting events or replies with an `Error` envelope.
 *
 * Wave 1 supports `Move`, `Stand`, `GoProne`, `ActivateMovementEnhancement`,
 * `TorsoTwist`, `ClearTurretJam`,
 * `ClearWeaponJam`, `SwitchStealthArmor`, `SwitchEquipment`, `UnitOrder`, `Attack`, `Physical`,
 * `Pass`, `AdvancePhase`, `Eject`, `Withdraw`, `RequestSpot`, `Concede`.
 * Lobby intents (`OccupySeat`, `LeaveSeat`, `Ready`, `LaunchMatch`) land in Wave 3b and slot in here as additional
 * discriminants.
 */
const orderHex = z.object({ q: z.number().int(), r: z.number().int() });
export const MoveIntentSchema = z.object({
  kind: z.literal('Move'),
  unitId: z.string().min(1),
  to: orderHex,
  path: z.array(orderHex.strict()).min(1).optional(),
  facing: z.number().int().min(0).max(5),
  movementType: z.string().min(1),
  hullDownEntryAttempt: z.boolean().optional(),
});
export type IMoveIntent = z.infer<typeof MoveIntentSchema>;

export const StandIntentSchema = z.object({
  kind: z.literal('Stand'),
  unitId: z.string().min(1),
});
export type IStandIntent = z.infer<typeof StandIntentSchema>;

export const GoProneIntentSchema = z.object({
  kind: z.literal('GoProne'),
  unitId: z.string().min(1),
});
export type IGoProneIntent = z.infer<typeof GoProneIntentSchema>;

export const ActivateMovementEnhancementIntentSchema = z.object({
  kind: z.literal('ActivateMovementEnhancement'),
  unitId: z.string().min(1),
  enhancement: z.enum(['MASC', 'Supercharger']),
});
export type IActivateMovementEnhancementIntent = z.infer<
  typeof ActivateMovementEnhancementIntentSchema
>;

export const TorsoTwistIntentSchema = z.object({
  kind: z.literal('TorsoTwist'),
  unitId: z.string().min(1),
  secondaryFacing: z.number().int().min(0).max(5),
});
export type ITorsoTwistIntent = z.infer<typeof TorsoTwistIntentSchema>;

export const ClearTurretJamIntentSchema = z.object({
  kind: z.literal('ClearTurretJam'),
  unitId: z.string().min(1),
});

export const ClearWeaponJamIntentSchema = z.object({
  kind: z.literal('ClearWeaponJam'),
  unitId: z.string().min(1),
  weaponId: z.string().min(1),
});

export const SwitchStealthArmorIntentSchema = z.object({
  kind: z.literal('SwitchStealthArmor'),
  unitId: z.string().min(1),
  on: z.boolean(),
});

export const UnitOrderIntentSchema = z.object({
  kind: z.literal('UnitOrder'),
  unitId: z.string().min(1),
  order: z.enum(UNIT_ORDERS),
});

export const SwitchEquipmentIntentSchema = z.object({
  kind: z.literal('SwitchEquipment'),
  unitId: z.string().min(1),
  on: z.boolean(),
  weaponId: z.string().min(1).optional(),
});

// Each target has its own mounts and modes. The first group retains the
// original wire fields, so a single legacy attack still has the same shape.
const attackGroup = z.object({
  targetId: z.string().min(1),
  weaponIds: z.array(z.string().min(1)).min(1),
  modesByWeaponId: z
    .record(z.string().min(1), z.enum(['Direct', 'Indirect', 'Heat']))
    .optional(),
});
export const AttackIntentSchema = attackGroup.extend({
  kind: z.literal('Attack'),
  attackerId: z.string().min(1),
  secondaryFacing: TorsoTwistIntentSchema.shape.secondaryFacing.optional(),
  /** A dual-turret vehicle's front turret. */
  frontTurretFacing: TorsoTwistIntentSchema.shape.secondaryFacing.optional(),
  secondaryTargets: z.array(attackGroup.strict()).min(1).optional(),
});
export type IAttackIntent = z.infer<typeof AttackIntentSchema>;

export const PhysicalIntentSchema = z.object({
  kind: z.literal('Physical'),
  attackerId: z.string().min(1),
  targetId: z.string().min(1),
  attackType: z.enum(SUPPORTED_PHYSICAL_ATTACK_TYPES),
  limb: z.enum(['leftArm', 'rightArm', 'leftLeg', 'rightLeg']).optional(),
});
export type IPhysicalIntent = z.infer<typeof PhysicalIntentSchema>;

export const RequestSpotIntentSchema = z.object({
  kind: z.literal('RequestSpot'),
  unitId: z.string().min(1),
  targetId: z.string().min(1),
});
export type IRequestSpotIntent = z.infer<typeof RequestSpotIntentSchema>;

export const PassIntentSchema = z.object({
  kind: z.literal('Pass'),
  unitId: z.string().min(1),
});
export type IPassIntent = z.infer<typeof PassIntentSchema>;

export const AdvancePhaseIntentSchema = z.object({
  kind: z.literal('AdvancePhase'),
  firstMover: z.enum(GameSide).optional(),
});
export type IAdvancePhaseIntent = z.infer<typeof AdvancePhaseIntentSchema>;

export const ConcedeIntentSchema = z.object({
  kind: z.literal('Concede'),
  side: z.enum(['player', 'opponent']),
});
export type IConcedeIntent = z.infer<typeof ConcedeIntentSchema>;

export const EjectIntentSchema = z.object({
  kind: z.literal('Eject'),
  unitId: z.string().min(1),
});
export type IEjectIntent = z.infer<typeof EjectIntentSchema>;

export const WithdrawIntentSchema = z.object({
  kind: z.literal('Withdraw'),
  unitId: z.string().min(1),
  edge: z.enum(['north', 'south', 'east', 'west']),
});
export type IWithdrawIntent = z.infer<typeof WithdrawIntentSchema>;

// ---------------------------------------------------------------------------
// Wave 3b lobby intents
// ---------------------------------------------------------------------------

/**
 * Lobby intents drive seat occupancy / readiness / launch. They share
 * the same `Intent` envelope as engine intents — the server's intent
 * dispatcher routes by `kind` to either the engine handler (Wave 1) or
 * the lobby handler (Wave 3b).
 *
 * Authorization: `ReassignSeat`, `SetAiSlot`, `SetHumanSlot`, and
 * `LaunchMatch` are host-only and the host check happens in the
 * dispatcher (the per-socket `playerId` from auth is compared to
 * `meta.hostPlayerId`). `OccupySeat`/`LeaveSeat`/`SetReady` are
 * scoped to the requesting player.
 */
export const OccupySeatIntentSchema = z.object({
  kind: z.literal('OccupySeat'),
  slotId: z.string().min(1),
});
export type IOccupySeatIntent = z.infer<typeof OccupySeatIntentSchema>;

export const LeaveSeatIntentSchema = z.object({
  kind: z.literal('LeaveSeat'),
  slotId: z.string().min(1),
});
export type ILeaveSeatIntent = z.infer<typeof LeaveSeatIntentSchema>;

export const ReassignSeatIntentSchema = z.object({
  kind: z.literal('ReassignSeat'),
  slotId: z.string().min(1),
  toSide: z.string().min(1),
  toSeat: z.number().int().positive(),
});
export type IReassignSeatIntent = z.infer<typeof ReassignSeatIntentSchema>;

export const SetAiSlotIntentSchema = z.object({
  kind: z.literal('SetAiSlot'),
  slotId: z.string().min(1),
  aiProfile: z.string().min(1).optional(),
});
export type ISetAiSlotIntent = z.infer<typeof SetAiSlotIntentSchema>;

export const SetHumanSlotIntentSchema = z.object({
  kind: z.literal('SetHumanSlot'),
  slotId: z.string().min(1),
});
export type ISetHumanSlotIntent = z.infer<typeof SetHumanSlotIntentSchema>;

export const SetReadyIntentSchema = z.object({
  kind: z.literal('SetReady'),
  slotId: z.string().min(1),
  ready: z.boolean(),
});
export type ISetReadyIntent = z.infer<typeof SetReadyIntentSchema>;

export const LaunchMatchIntentSchema = z.object({
  kind: z.literal('LaunchMatch'),
});
export type ILaunchMatchIntent = z.infer<typeof LaunchMatchIntentSchema>;

// ---------------------------------------------------------------------------
// Wave 4 reconnection lobby intents
// ---------------------------------------------------------------------------

/**
 * MarkSeatAi — host-only intent to convert a `pending` (disconnected)
 * human seat into an AI-controlled seat so the rest of the match can
 * continue. The seat's `kind` flips from `'human'` to `'ai'`, the
 * pending grace timer is cleared, and if no other seats remain pending
 * the server unpauses the match (broadcasts `MatchResumed`).
 */
export const MarkSeatAiIntentSchema = z.object({
  kind: z.literal('MarkSeatAi'),
  slotId: z.string().min(1),
  aiProfile: z.string().min(1).optional(),
});
export type IMarkSeatAiIntent = z.infer<typeof MarkSeatAiIntentSchema>;

/**
 * ForfeitMatch — host-only escape hatch. Concedes the match on behalf
 * of the side that has the timed-out seat so the other humans get
 * credit for a clean win instead of a hung lobby. Server resolves which
 * side to concede based on the host's own side assignment (host
 * forfeits the OPPOSITE side — i.e., declares the host's opponent the
 * winner). For Wave 4 we keep the resolution simple: concede the side
 * that is NOT the host's side. In a co-op mission that side is the
 * server's, so the host gives up their own side instead.
 */
export const ForfeitMatchIntentSchema = z.object({
  kind: z.literal('ForfeitMatch'),
});
export type IForfeitMatchIntent = z.infer<typeof ForfeitMatchIntentSchema>;

/**
 * Player-safe rewind REQUEST. Derives no combat event: the host
 * records it for GM review. A rewind CUT (targetRevision on any
 * other kind) is GM-only and belongs on the commit route.
 */
export const RewindRequestIntentSchema = z.object({
  kind: z.literal('RewindRequest'),
  targetRevision: z.number().int().nonnegative(),
  reason: z.string().min(1),
});
export type IRewindRequestIntent = z.infer<typeof RewindRequestIntentSchema>;

export const IntentPayloadSchema = z.discriminatedUnion('kind', [
  MoveIntentSchema,
  StandIntentSchema,
  GoProneIntentSchema,
  ActivateMovementEnhancementIntentSchema,
  TorsoTwistIntentSchema,
  ClearTurretJamIntentSchema,
  ClearWeaponJamIntentSchema,
  SwitchStealthArmorIntentSchema,
  SwitchEquipmentIntentSchema,
  UnitOrderIntentSchema,
  AttackIntentSchema,
  PhysicalIntentSchema,
  RequestSpotIntentSchema,
  AdvancePhaseIntentSchema,
  PassIntentSchema,
  ConcedeIntentSchema,
  EjectIntentSchema,
  WithdrawIntentSchema,
  OccupySeatIntentSchema,
  LeaveSeatIntentSchema,
  ReassignSeatIntentSchema,
  SetAiSlotIntentSchema,
  SetHumanSlotIntentSchema,
  SetReadyIntentSchema,
  LaunchMatchIntentSchema,
  MarkSeatAiIntentSchema,
  ForfeitMatchIntentSchema,
  RewindRequestIntentSchema,
]);
export type IIntentPayload = z.infer<typeof IntentPayloadSchema>;

/**
 * The server is the sole source of randomness. Any intent that smuggles
 * dice values (`roll`, `rolls`, `diceValue`, etc.) must be refused so a
 * client cannot bias outcomes. Zod `z.object` variants strip unknown
 * keys, so this list is invisible to IntentSchema. The refusal is
 * enforced at the socket door on the RAW envelope
 * (bindMultiplayerSocketConnection.handleInbound) and again in
 * ServerMatchHostIntent as defence in depth for callers that reach
 * handleIntent directly.
 */
const FORBIDDEN_DICE_KEYS = [
  'roll',
  'rolls',
  'diceValue',
  'diceValues',
  'dice',
  'rollResult',
  'rollResults',
] as const;

/**
 * Returns true iff the parsed intent payload carries any of the
 * server-forbidden dice fields. Exported so tests can drive it
 * directly.
 */
export function intentHasForbiddenDiceField(payload: unknown): boolean {
  if (!payload || typeof payload !== 'object') return false;
  const record = payload as Record<string, unknown>;
  for (const key of FORBIDDEN_DICE_KEYS) {
    if (key in record) return true;
  }
  return false;
}

/**
 * A deliberate order gets a new id. A retry keeps the id and viewer head.
 * Journal-backed hosts recognize exact retries by their durable receipts.
 * Legacy hosts retain the D7 duplicate refusal. The schema admits older
 * clients without these fields only where the host requires no viewer head.
 */
export const IntentSchema = z.object({
  kind: z.literal('Intent'),
  matchId: matchIdSchema,
  ts: tsSchema,
  playerId: z.string().min(1),
  intent: IntentPayloadSchema,
  intentId: z.string().min(1).optional(),
  /** Captured when issued. Retries always keep the same viewer head. */
  expectedHead: z
    .object({
      streamGeneration: streamGenerationSchema,
      deliveryCursor: z.number().int().min(-1).max(Number.MAX_SAFE_INTEGER),
    })
    .optional(),
});
export type IIntent = z.infer<typeof IntentSchema>;

/**
 * Client and server send independent keepalives every 20 seconds.
 * A caught-up client also uses an inbound heartbeat to retry confirmed
 * orders whose journal publication is pending.
 */
export const HeartbeatSchema = z.object({
  kind: z.literal('Heartbeat'),
  matchId: matchIdSchema,
  ts: tsSchema,
});
export type IHeartbeat = z.infer<typeof HeartbeatSchema>;

// ---------------------------------------------------------------------------
// Co-op campaign-sync frames
// ---------------------------------------------------------------------------

const CampaignSyncRoleSchema = z.enum(['host', 'guest']);
const CampaignParticipationChoiceSchema = z.enum(['deploy', 'command-hq']);

export const CampaignJoinSchema = z.object({
  kind: z.literal('CampaignJoin'),
  matchId: matchIdSchema,
  ts: tsSchema,
  playerId: z.string().min(1),
  role: CampaignSyncRoleSchema,
  token: z.string().min(1).optional(),
  roomCode: z.string().min(1).optional(),
  lastSeq: z.number().int().nonnegative().optional(),
});
export type ICampaignJoin = z.infer<typeof CampaignJoinSchema>;

export const CampaignProposalSchema = z.object({
  kind: z.literal('CampaignProposal'),
  matchId: matchIdSchema,
  ts: tsSchema,
  playerId: z.string().min(1),
  proposal: z.unknown(),
});
export type ICampaignProposal = z.infer<typeof CampaignProposalSchema>;

export const CampaignDecisionSchema = z.object({
  kind: z.literal('CampaignDecision'),
  matchId: matchIdSchema,
  ts: tsSchema,
  playerId: z.string().min(1),
  proposalId: z.string().min(1),
  decision: z.enum(['approve', 'veto']),
});
export type ICampaignDecision = z.infer<typeof CampaignDecisionSchema>;

export const CoopBattleConsequencesSchema = z.object({
  campaignId: z.string().min(1),
  matchId: z.string().min(1),
  outcomeVersion: z.number().int().positive().optional(),
  fundsDelta: z.number().finite(),
  fundsReason: z.string().min(1),
  salvageValue: z.number().finite().nonnegative(),
  rosterChanges: z.array(rosterUnitSchema).readonly(),
});
export type ICoopBattleConsequences = z.infer<
  typeof CoopBattleConsequencesSchema
>;

export const CampaignReconcileBattleIntentSchema = z.object({
  kind: z.literal('ReconcileBattle'),
  campaignId: z.string().min(1),
  intentId: z.string().min(1),
  payload: CoopBattleConsequencesSchema,
});
export type ICampaignReconcileBattleIntent = z.infer<
  typeof CampaignReconcileBattleIntentSchema
>;

/**
 * Host-only GM funds intervention (roadmap unit U92): an approval's id, its
 * public summary (at least one non-space character) and a signed whole
 * C-bill delta. It is only on the host-intent frame, never in
 * `CampaignIntentSchema`, so no guest path parses it.
 */
export const CampaignApplyGmInterventionIntentSchema = z.object({
  kind: z.literal('ApplyGmIntervention'),
  campaignId: z.string().min(1),
  intentId: z.string().min(1),
  payload: z.object({
    interventionId: z.string().min(1),
    summary: z.string().regex(/\S/),
    deltaCBills: z.number().int(),
  }),
});

/**
 * Host-authorized campaign intent. Unlike a guest proposal, this frame is
 * committed immediately by the server-resident campaign host after the
 * socket binder verifies the authenticated player is the match host.
 */
export const CampaignHostIntentSchema = z.object({
  kind: z.literal('CampaignHostIntent'),
  matchId: matchIdSchema,
  ts: tsSchema,
  playerId: z.string().min(1),
  intent: z.union([
    CampaignIntentSchema,
    CampaignReconcileBattleIntentSchema,
    CampaignApplyGmInterventionIntentSchema,
    sharedRulesIntentSchema,
  ]),
});
export type ICampaignHostIntent = z.infer<typeof CampaignHostIntentSchema>;

export const CampaignParticipationPayloadSchema = z
  .object({
    missionId: z.string().min(1),
    forceId: z.string().min(1),
    choice: CampaignParticipationChoiceSchema,
  })
  .strict();
export type ICampaignParticipationPayload = z.infer<
  typeof CampaignParticipationPayloadSchema
>;

export const CampaignParticipationSchema = z.object({
  kind: z.literal('CampaignParticipation'),
  matchId: matchIdSchema,
  ts: tsSchema,
  playerId: z.string().min(1),
  participation: CampaignParticipationPayloadSchema,
});
export type ICampaignParticipation = z.infer<
  typeof CampaignParticipationSchema
>;

/**
 * Legacy numeric observation only; never durable application evidence.
 */
export const CampaignAckSchema = z.object({
  kind: z.literal('CampaignAck'),
  matchId: matchIdSchema,
  ts: tsSchema,
  playerId: z.string().min(1),
  campaignId: z.string().min(1),
  revision: z.number().int().nonnegative(),
  appliedView: z.never().optional(),
});
export type ICampaignAck = z.infer<typeof CampaignAckSchema>;

export const CampaignAppliedViewSchema = z
  .object({
    viewId: z.string().min(1),
    receiptId: z.string().min(1),
    previousReceiptId: z.string().min(1).nullable(),
  })
  .strict();
export type ICampaignAppliedView = z.infer<typeof CampaignAppliedViewSchema>;

/** Same opaque receipt in both directions; server confirmation follows commit. */
export const CampaignApplicationAckSchema = z
  .object({
    kind: z.literal('CampaignAck'),
    matchId: matchIdSchema,
    ts: tsSchema,
    playerId: z.string().min(1),
    campaignId: z.string().min(1),
    appliedView: CampaignAppliedViewSchema,
  })
  .strict();
export type ICampaignApplicationAck = z.infer<
  typeof CampaignApplicationAckSchema
>;

export const CampaignSyncClientKindSchema = z.enum([
  'CampaignJoin',
  'CampaignGrantJoin',
  'CampaignGrantAck',
  'CampaignProposal',
  'CampaignDecision',
  'CampaignHostIntent',
  'CampaignParticipation',
  'CampaignAck',
]);
export type CampaignSyncClientKind = z.infer<
  typeof CampaignSyncClientKindSchema
>;

export function assertKnownCampaignSyncFrameKind(
  kind: unknown,
): asserts kind is CampaignSyncClientKind {
  const parsed = CampaignSyncClientKindSchema.safeParse(kind);
  if (!parsed.success) {
    throw new Error(`Unknown campaign-sync frame kind: ${String(kind)}`);
  }
}

export const ClientMessageSchema = z.discriminatedUnion('kind', [
  SessionJoinSchema,
  DeliveryAckSchema,
  IntentSchema,
  HeartbeatSchema,
  CampaignJoinSchema,
  CampaignGrantJoinSchema,
  CampaignGrantAckSchema,
  CampaignProposalSchema,
  CampaignDecisionSchema,
  CampaignHostIntentSchema,
  CampaignParticipationSchema,
  CampaignAckSchema,
]);
export type IClientMessage = z.infer<typeof ClientMessageSchema>;
export type ICampaignClientMessage = Extract<
  IClientMessage,
  {
    kind:
      | 'Heartbeat'
      | 'CampaignJoin'
      | 'CampaignGrantJoin'
      | 'CampaignGrantAck'
      | 'CampaignProposal'
      | 'CampaignDecision'
      | 'CampaignHostIntent'
      | 'CampaignParticipation'
      | 'CampaignAck';
  }
>;

export function isCampaignClientMessage(
  message: IClientMessage,
): message is ICampaignClientMessage {
  return (
    message.kind === 'Heartbeat' ||
    message.kind === 'CampaignJoin' ||
    message.kind === 'CampaignGrantJoin' ||
    message.kind === 'CampaignGrantAck' ||
    message.kind === 'CampaignProposal' ||
    message.kind === 'CampaignDecision' ||
    message.kind === 'CampaignHostIntent' ||
    message.kind === 'CampaignParticipation' ||
    message.kind === 'CampaignAck'
  );
}

// =============================================================================
// Server -> Client messages
// =============================================================================

/**
 * ReplayStart / ReplayChunk / ReplayEnd — the replay stream the server
 * sends right after a successful `SessionJoin`. The chunked shape lets
 * us stream large match histories without a single megabyte payload.
 *
 * Wave 1 always sends a single chunk because matches are short and
 * in-memory; Wave 4 (reconnect) MAY chunk by event count when matches
 * grow.
 */
export const ReplayStartSchema = z.object({
  kind: z.literal('ReplayStart'),
  matchId: matchIdSchema,
  ts: tsSchema,
  /** Issued only after viewer authorization on a generation-aware host. */
  streamGeneration: streamGenerationSchema.optional(),
  /**
   * Authority-space start of this replay. Present on GM/authority
   * projections and on old servers. Player projections omit it and
   * carry `fromDeliverySequence` instead. Optional so both shapes
   * parse.
   */
  fromSeq: z.number().int().nonnegative().optional(),
  /**
   * Delivery-space start of this replay: the lowest per-viewer
   * `deliverySequence` included in this stream. Player projections
   * carry this instead of `fromSeq`. Per-viewer numbering is gapless,
   * so `toDeliverySequence - fromDeliverySequence + 1` equals
   * `totalEvents` and span-vs-count arithmetic yields no hidden-event
   * count. Optional so an old server that only sends `fromSeq` still
   * parses.
   */
  fromDeliverySequence: z.number().int().nonnegative().optional(),
  totalEvents: z.number().int().nonnegative(),
  /**
   * Present only for a replacement baseline after a rewind or a lost
   * delivery map. Drop applied events and numbering before the replay.
   * Keep pending orders only if both generations are present and equal.
   * The server stamps this marker after the viewer publication guard.
   */
  replacesStream: z.literal(true).optional(),
});
export type IReplayStart = z.infer<typeof ReplayStartSchema>;

/**
 * ReplayChunk — one batch of historical events. We keep `events` as
 * unknown[] at the wire layer because the engine's `IGameEvent` shape is
 * a deeply nested discriminated union we don't want to re-validate per
 * message; the client trusts the server's invariants and casts.
 */
export const ReplayChunkSchema = z.object({
  kind: z.literal('ReplayChunk'),
  matchId: matchIdSchema,
  ts: tsSchema,
  events: z.array(z.unknown()),
  /**
   * Per-item delivery numbers for this chunk, same length as `events`
   * when present. Index i is the `deliverySequence` of events[i].
   * Optional so an old server that only sent events still parses.
   */
  deliverySequences: z.array(z.number().int().nonnegative()).optional(),
});
export type IReplayChunk = z.infer<typeof ReplayChunkSchema>;

export const ReplayEndSchema = z.object({
  kind: z.literal('ReplayEnd'),
  matchId: matchIdSchema,
  ts: tsSchema,
  /**
   * Authority-space end of this replay. Present on GM/authority
   * projections and on old servers. Used to un-pin a delivery hole
   * whose revealing frame still carried `event.sequence`. Player
   * projections omit it; pin-release prefers `toDeliverySequence`.
   * Optional so a player-projected envelope still parses.
   */
  toSeq: z.number().int().nonnegative().optional(),
  /**
   * Delivery-space end of this replay: the highest `deliverySequence`
   * included in this stream. A client that no longer sees
   * `event.sequence` releases its gap pin against this number.
   * Player projections carry this instead of `toSeq`. Optional so
   * an old server that only sends `toSeq` still parses.
   */
  toDeliverySequence: z.number().int().nonnegative().optional(),
});
export type IReplayEnd = z.infer<typeof ReplayEndSchema>;

/**
 * Event — a single live game event broadcast to every socket attached
 * to the match (including the originator, so client state-sync is
 * driven by broadcasts not optimistic local mutations).
 */
export const EventMessageSchema = z.object({
  kind: z.literal('Event'),
  matchId: matchIdSchema,
  ts: tsSchema,
  event: z.unknown(),
  /**
   * This viewer's own gapless delivery sequence, independent of the
   * authority sequence inside `event`.
   *
   * A hole here means a frame was genuinely LOST. A hole in the
   * authority sequence means no such thing - under fog it usually means
   * the viewer was not allowed to see that event - which is why gap
   * detection can only be built on this number.
   *
   * Optional while the server rolls it out; a frame without it is a
   * pre-rollout frame, not a gap.
   */
  deliverySequence: z.number().int().nonnegative().optional(),
});
export type IEventMessage = z.infer<typeof EventMessageSchema>;

/**
 * Error — typed error frame. `code` is a stable string so clients can
 * branch on it; `reason` is a human-readable detail. Connection stays
 * OPEN unless the server also follows up with `Close`.
 */
export const ErrorCodeSchema = z.enum([
  'BAD_ENVELOPE',
  'PROTOCOL_VIOLATION',
  'INVALID_INTENT',
  'UNKNOWN_INTENT',
  'UNKNOWN_MATCH',
  'AUTH_REJECTED',
  'STORE_FAILURE',
  'INTERNAL_ERROR',
  // Wave 4: engine-mutating intent rejected because the match is
  // paused waiting for a pending peer to reconnect (or for the host
  // to override via MarkSeatAi / ForfeitMatch).
  'MATCH_PAUSED',
  // harden-multiplayer-transport (M2) — intent integrity defenses.
  // RATE_LIMITED: the connection exceeded its per-connection
  //   token-bucket intent budget. Non-fatal — the connection stays
  //   open and no event is appended (design D6).
  // DUPLICATE_INTENT: an intent whose `intentId` the server has
  //   already accepted for this match was re-sent — a replayed
  //   envelope cannot re-trigger an action (design D7).
  'RATE_LIMITED',
  'DUPLICATE_INTENT',
  // Campaign progression refused until every retained participant has
  // acknowledged the campaign event-log head.
  'CAMPAIGN_NOT_CONVERGED',
  // add-authoritative-history-branches (task 2.2) — an engine-mutating
  // command arrived while a correction lease is rebuilding this match's
  // history. Retryable and non-fatal: the connection stays open, no
  // event is appended, and the stream reopens on lease expiry, release,
  // or activation. Deliberately NOT a resync instruction — the head a
  // client would resync to is the one the rebuild is replacing.
  'PROJECTION_REBUILDING',
  // Another writer moved the campaign head between this command's replay
  // and its append. Non-fatal and NOT the client's fault: the connection
  // stays open, nothing was appended, and the frame carries where the
  // head actually is plus what to do about it.
  'CAMPAIGN_STALE_HEAD',
  // An order or command names a history this viewer no longer holds.
  // Combat socket refusals omit the private authority head.
  'STALE_BRANCH',
  // A rewind-cut payload reached the live intent path from a non-host.
  'GM_ONLY',
  // Umbrella 15.4 binder: recovery refused this match's authority and
  // quarantined the session. Distinct from UNKNOWN_MATCH so a known
  // corrupt match is not described as missing.
  'MATCH_QUARANTINED',
  // The host ended this co-op campaign session. Final for the session: a
  // client leaves it instead of reconnecting. Distinct from UNKNOWN_MATCH
  // so a player who was away learns what happened.
  'CAMPAIGN_SESSION_ENDED',
]);
export type IErrorCode = z.infer<typeof ErrorCodeSchema>;

/** The command committed. Request its publication using the original envelope. */
export const RETRY_COMMITTED_ORDER = 'retry-committed-order';

/** Admission was unavailable. This conveys no receipt or membership facts.
 * Only a previously confirmed commit can continue its publication retry. */
export const RETRY_PENDING_ADMISSION = 'retry-pending-admission';

/**
 * Error — typed error frame. `intentId` correlates the error back to
 * the rejected `Intent` envelope (M2 integrity work — `RATE_LIMITED`
 * and `DUPLICATE_INTENT` both carry it so a client can surface "that
 * specific action was rejected" rather than a generic banner).
 */
export const ErrorMessageSchema = z.object({
  kind: z.literal('Error'),
  matchId: matchIdSchema,
  ts: tsSchema,
  code: ErrorCodeSchema,
  reason: z.string().optional(),
  intentId: z.string().min(1).optional(),
  /**
   * Where the authority's head is, for a refusal caused by the head
   * moving. Optional because most error codes have no head to report.
   */
  conflictHead: z
    .object({
      branchId: z.string().min(1),
      revision: z.number().int().nonnegative(),
    })
    .optional(),
  /**
   * Campaign rebuild / launch-shaped head. Same {branchId, revision}
   * pair as conflictHead; named activeHead so the campaign lifecycle
   * door and the 17.3 launch refusal read one field.
   */
  activeHead: z
    .object({
      branchId: z.string().min(1),
      revision: z.number().int().nonnegative(),
    })
    .optional(),
  /**
   * What the client should do next. Carried on the frame rather than
   * inferred from the code, so a client that does not recognise a code
   * still knows the move. Only STORE_FAILURE with RETRY_COMMITTED_ORDER
   * confirms a durable order awaiting publication.
   */
  recoveryAction: z.string().min(1).optional(),
  /**
   * Present when this Error is an invalidated-artifact refusal. Same
   * Error frame (not a new transport); the client needs the sealed
   * branch and revision, not a reason string alone.
   */
  artifactKind: z.string().min(1).optional(),
  artifactId: z.string().min(1).optional(),
  branchId: z.string().min(1).optional(),
  revision: z.number().int().nonnegative().optional(),
});
export type IErrorMessage = z.infer<typeof ErrorMessageSchema>;

/**
 * Close — server-initiated terminal frame. After this, the server will
 * drop the underlying socket. Clients should not attempt to reconnect
 * for the same match unless `code` is `STORE_FAILURE` or transient.
 */
export const CloseSchema = z.object({
  kind: z.literal('Close'),
  matchId: matchIdSchema,
  ts: tsSchema,
  code: ErrorCodeSchema.optional(),
  reason: z.string().optional(),
});
export type IClose = z.infer<typeof CloseSchema>;

/**
 * LobbyUpdated — Wave 3b. Broadcast to all sockets in the match
 * whenever the seats array or status changes (occupy, leave, reassign,
 * AI toggle, ready, launch). Joiners haven't built an
 * `InteractiveSession` yet but still need to render the lobby grid, so
 * this envelope is intentionally separate from `Event`.
 */
export const LobbyUpdatedSchema = z.object({
  kind: z.literal('LobbyUpdated'),
  matchId: matchIdSchema,
  ts: tsSchema,
  intentId: z.string().min(1).optional(),
  seats: z.array(MatchSeatSchema),
  status: z.enum(MATCH_STATUSES),
  hostPlayerId: z.string().min(1),
});
export type ILobbyUpdated = z.infer<typeof LobbyUpdatedSchema>;

// ---------------------------------------------------------------------------
// Wave 4 reconnection envelopes
// ---------------------------------------------------------------------------

/**
 * Why the server paused a match. One code per pause cause:
 *   - `peer-pending`: a human seat disconnected and is inside its grace
 *     window.
 *   - `gm-absent`: the campaign GM of a co-op mission is not connected.
 *   - `opponent-fault`: the server-driven co-op opponent stopped after
 *     an error.
 * A fixed code only: no infrastructure detail ever rides on it.
 */
export const MatchPauseReasonSchema = z.enum([
  'peer-pending',
  'gm-absent',
  'opponent-fault',
]);
export type MatchPauseReason = z.infer<typeof MatchPauseReasonSchema>;

/**
 * MatchPaused — a snapshot of why the match is paused. While paused, the
 * server rejects engine-mutating intents with `MATCH_PAUSED`.
 *
 * `reason` is the active cause with the highest precedence
 * (`opponent-fault`, then `gm-absent`, then `peer-pending`). A later
 * `MatchPaused` replaces the earlier snapshot; `MatchResumed` follows
 * only once every cause has cleared.
 *
 * `pendingSlots` enumerates every slotId currently pending so the
 * client can render multi-drop scenarios (e.g., two players lost wifi
 * simultaneously) without inferring from seat colors alone. It may be
 * empty for a non-peer cause; the grace fields accompany pending slots.
 */
export const MatchPausedSchema = z.object({
  kind: z.literal('MatchPaused'),
  matchId: matchIdSchema,
  ts: tsSchema,
  reason: MatchPauseReasonSchema,
  pendingSlots: z.array(z.string().min(1)),
  graceRemainingMs: z.number().int().nonnegative().optional(),
  pendingExpiresAtMs: z.number().int().nonnegative().optional(),
});
export type IMatchPaused = z.infer<typeof MatchPausedSchema>;

/**
 * MatchResumed — broadcast when the last pending seat reconnects (or
 * is replaced by AI via `MarkSeatAi`). Pairs with `MatchPaused`.
 */
export const MatchResumedSchema = z.object({
  kind: z.literal('MatchResumed'),
  matchId: matchIdSchema,
  ts: tsSchema,
});
export type IMatchResumed = z.infer<typeof MatchResumedSchema>;

/**
 * SeatTimedOut — broadcast when the grace timer for a `pending` seat
 * expires without a reconnect. The host's UI promotes this to a modal
 * offering `MarkSeatAi` / `ForfeitMatch` (or "wait longer" — in Wave 4
 * "wait longer" is implicit; the timer simply restarts on host inaction
 * after the next intent).
 */
export const SeatTimedOutSchema = z.object({
  kind: z.literal('SeatTimedOut'),
  matchId: matchIdSchema,
  ts: tsSchema,
  slotId: z.string().min(1),
  playerId: z.string().min(1),
});
export type ISeatTimedOut = z.infer<typeof SeatTimedOutSchema>;

/**
 * HostMigrated — `harden-multiplayer-transport` (M2), design D4.
 * Broadcast when the player holding `hostPlayerId` loses their
 * connection and the server promotes a surviving connected human seat
 * to host so privileged operations remain available. The match does
 * NOT abort — authority always lived on the server, so this is a
 * privilege reassignment, not a state transfer. `previousHostPlayerId`
 * lets the UI explain the change ("X dropped — Y is now host").
 */
export const HostMigratedSchema = z.object({
  kind: z.literal('HostMigrated'),
  matchId: matchIdSchema,
  ts: tsSchema,
  previousHostPlayerId: z.string().min(1),
  hostPlayerId: z.string().min(1),
});
export type IHostMigrated = z.infer<typeof HostMigratedSchema>;

export const CampaignSnapshotMessageSchema = z
  .object({
    kind: z.literal('CampaignSnapshot'),
    matchId: matchIdSchema,
    ts: tsSchema,
    event: CampaignEventEnvelopeSchema,
    appliedView: CampaignAppliedViewSchema.optional(),
    hydrationFacts: z.array(CampaignEventEnvelopeSchema).optional(),
  })
  .superRefine((frame, ctx) => {
    if (!frame.appliedView) return;
    const facts = frame.hydrationFacts;
    if (
      frame.event.type !== 'CampaignSnapshotPublished' ||
      (frame.event.sequence === -1) !==
        (frame.appliedView.previousReceiptId === null) ||
      (frame.appliedView.previousReceiptId === null &&
        (frame.event.sequence !== -1 || !facts)) ||
      facts?.some(
        (fact, i) =>
          fact.type !== 'CampaignMissionLaunched' ||
          fact.campaignId !== frame.event.campaignId ||
          fact.sequence < 0 ||
          (i > 0 && fact.sequence <= facts[i - 1].sequence),
      )
    ) {
      ctx.addIssue({
        code: 'custom',
        message: 'Invalid application snapshot or hydration bundle',
      });
    }
  });
export type ICampaignSnapshotMessage = z.infer<
  typeof CampaignSnapshotMessageSchema
>;

export const CampaignEventMessageSchema = z
  .object({
    kind: z.literal('CampaignEvent'),
    matchId: matchIdSchema,
    ts: tsSchema,
    event: CampaignEventEnvelopeSchema,
    appliedView: CampaignAppliedViewSchema.optional(),
  })
  .superRefine((frame, ctx) => {
    if (
      frame.appliedView &&
      (frame.event.type === 'CampaignSnapshotPublished' ||
        frame.event.sequence < 0 ||
        frame.appliedView.previousReceiptId === null)
    ) {
      ctx.addIssue({ code: 'custom', message: 'Invalid application event' });
    }
  });
export type ICampaignEventMessage = z.infer<typeof CampaignEventMessageSchema>;

export const CampaignProposalMessageSchema = z.object({
  kind: z.literal('CampaignProposal'),
  matchId: matchIdSchema,
  ts: tsSchema,
  proposal: z.unknown(),
});
export type ICampaignProposalMessage = z.infer<
  typeof CampaignProposalMessageSchema
>;

export const CampaignDecisionMessageSchema = z.object({
  kind: z.literal('CampaignDecision'),
  matchId: matchIdSchema,
  ts: tsSchema,
  proposalId: z.string().min(1),
  result: z.unknown(),
});
export type ICampaignDecisionMessage = z.infer<
  typeof CampaignDecisionMessageSchema
>;

export const CampaignParticipationMessageSchema = z.object({
  kind: z.literal('CampaignParticipation'),
  matchId: matchIdSchema,
  ts: tsSchema,
  playerId: z.string().min(1),
  role: CampaignSyncRoleSchema,
  participation: CampaignParticipationPayloadSchema,
});
export type ICampaignParticipationMessage = z.infer<
  typeof CampaignParticipationMessageSchema
>;

/**
 * CampaignRulesChanged: the campaign's public battle rules changed in a
 * committed save. It carries no rules, sequence or revision, so it applies
 * and acknowledges nothing; a client only re-reads the rules over its
 * authenticated route. Players can be withheld the save's snapshot.
 */
export const CampaignRulesChangedMessageSchema = z.strictObject({
  kind: z.literal('CampaignRulesChanged'),
  matchId: matchIdSchema,
  ts: tsSchema,
});
export type ICampaignRulesChangedMessage = z.infer<
  typeof CampaignRulesChangedMessageSchema
>;

/** A private receipt. Event ranges and server-side request fingerprints
 * remain on the host, including when the command's events are concealed. */
export const IntentAckSchema = z.object({
  kind: z.literal('IntentAck'),
  matchId: matchIdSchema,
  ts: tsSchema,
  intentId: z.string().min(1),
});

export const ServerMessageSchema = z.discriminatedUnion('kind', [
  ReplayStartSchema,
  ReplayChunkSchema,
  ReplayEndSchema,
  EventMessageSchema,
  IntentAckSchema,
  HeartbeatSchema,
  ErrorMessageSchema,
  CloseSchema,
  LobbyUpdatedSchema,
  MatchPausedSchema,
  MatchResumedSchema,
  SeatTimedOutSchema,
  HostMigratedSchema,
  CampaignSnapshotMessageSchema,
  CampaignEventMessageSchema,
  CampaignProposalMessageSchema,
  CampaignDecisionMessageSchema,
  CampaignParticipationMessageSchema,
  CampaignGrantDeliverySchema,
  CampaignGrantRebaselineSchema,
  CampaignGrantSnapshotSchema,
  CampaignRulesChangedMessageSchema,
]);
export type IServerMessage = z.infer<typeof ServerMessageSchema>;

/** Staged campaign composition preserves the generic client/server kind sets. */
export const CampaignApplicationClientMessageSchema = z.union([
  CampaignApplicationAckSchema,
  ClientMessageSchema,
]);
export const CampaignApplicationServerMessageSchema = z.union([
  CampaignApplicationAckSchema,
  ServerMessageSchema,
]);
export type ICampaignApplicationOffer = (
  | ICampaignSnapshotMessage
  | ICampaignEventMessage
) & { appliedView: ICampaignAppliedView };

// =============================================================================
// Constants
// =============================================================================

/**
 * Heartbeat interval: server sends one every 20s.
 * Missed-heartbeat timeout: 60s without an inbound message = treat the
 * connection as dead. The 3x ratio absorbs a one-tick TCP retransmit
 * blip without a false positive.
 */
export const HEARTBEAT_INTERVAL_MS = 20_000;
export const HEARTBEAT_TIMEOUT_MS = 60_000;

/**
 * Reconnect backoff: capped exponential. Used by `client.ts`.
 */
export const RECONNECT_INITIAL_MS = 500;
export const RECONNECT_MAX_MS = 30_000;
export const RECONNECT_MULTIPLIER = 2;

/**
 * Wave 4 — default grace window before a `pending` seat times out and
 * the host gets the SeatTimedOut prompt. Configurable per-match in a
 * follow-up; for now this is the constant the server uses.
 *
 * 60s is long enough for a
 * browser refresh or wifi roam, short enough that a hung match doesn't
 * waste the other players' evening.
 */
export const RECONNECT_GRACE_MS = 60_000;

/**
 * Wave 4 — replay chunk size. Long matches can accrue thousands of
 * events; chunking the replay payload avoids one huge socket frame.
 */
export const REPLAY_CHUNK_SIZE = 64;

/**
 * harden-multiplayer-transport (M2), design D6 — per-connection intent
 * rate-limit budget (token bucket).
 *
 *   - `INTENT_RATE_LIMIT_CAPACITY` is the bucket size: the maximum
 *     burst of intents a connection may fire back-to-back.
 *   - `INTENT_RATE_LIMIT_REFILL_PER_SEC` is the steady-state refill
 *     rate in tokens per second.
 *
 * The budget is deliberately generous: a worst-case human in a fast
 * BattleTech turn declares a handful of moves/attacks plus phase
 * advances — well under 1 intent/sec sustained, with short bursts. A
 * burst capacity of 20 and a 5/sec refill means a human cannot
 * out-click the limiter, while an automated flood (hundreds of intents
 * per second) trips it within the first ~20 messages. The constants
 * are exported so a stress test can import + assert against them
 * rather than hardcoding magic numbers.
 */
export const INTENT_RATE_LIMIT_CAPACITY = 20;
export const INTENT_RATE_LIMIT_REFILL_PER_SEC = 5;

/**
 * harden-multiplayer-transport (M2), design D7 — bound on the
 * per-match accepted-intent-id set used for replay-attack detection.
 * The set only needs to cover the window an attacker could realistically
 * replay within; once it exceeds this size the oldest ids are evicted
 * (a replay older than `INTENT_REPLAY_WINDOW` events is no longer a
 * meaningful attack — the game state has moved far past it).
 */
export const INTENT_REPLAY_WINDOW = 2048;

// =============================================================================
// Helper builders
// =============================================================================

/**
 * Stamp `ts` once at the call site; helps tests inject a fixed clock
 * without monkey-patching `Date.now`.
 */
export function nowIso(): string {
  return new Date().toISOString();
}
