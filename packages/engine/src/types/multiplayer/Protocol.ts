/**
 * Multiplayer Transport Protocol
 *
 * Defines the wire-level envelopes exchanged between the WebSocket server (`ServerMatchHost`)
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
 *   - The unions are *open for extension*. Adding a new
 *     variant is a non-breaking change for older clients only if the
 *     server keeps emitting the variants the older client already knows.
 */

import { z } from 'zod';

import { SITE_CLIMATES } from '@/types/battlefield/SiteProfile';
import {
  CampaignEventEnvelopeSchema,
  CampaignIntentSchema,
  rosterUnitSchema,
} from '@/types/campaign/campaignSyncSchemas';
import { sharedRulesIntentSchema } from '@/types/campaign/SharedBattleRules';
import { TerrainPreset } from '@/types/encounter';
import { mapNumberSchema } from '@/types/gameplay/BattleLimits';
import {
  AIMED_LOCATIONS,
  CALLED_SHOTS_DIRECTIONS,
} from '@/types/gameplay/CombatLocationTypes';
import { FOG_DETAILS } from '@/types/gameplay/FogView';
import { PHYSICAL_ORDER_LIMBS } from '@/types/gameplay/GameSessionAttackEvents';
import { GamePhase, GameSide } from '@/types/gameplay/GameSessionCoreTypes';
import { bombLoadShape } from '@/types/gameplay/GameSessionHexAttackEvents';
import { ARTILLERY_ROUNDS } from '@/types/gameplay/GameSessionHexAttackEvents';
import {
  MOVEMENT_STATE_ORDERS,
  UNIT_ORDERS,
} from '@/types/gameplay/GameSessionMovementEvents';
import { gmCorrectionOrderSchema } from '@/types/gameplay/GmCorrectionSchema';
import { WEAPON_FIRE_MODES } from '@/types/gameplay/IndirectFireInterfaces';
import { encounterMissionSchema } from '@/utils/gameplay/objectives/missionCondition';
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
import { PlayerRefSchema } from './Player';
import { UnitPickSchema } from './UnitPick';

export {
  CampaignGrantDeliverySchema,
  CampaignGrantJoinSchema,
  CampaignGrantRebaselineSchema,
  CampaignGrantSnapshotSchema,
} from './CampaignGrantProtocol';

/**
 * Every envelope carries `kind`, `matchId`, and `ts`. The base schema is
 * a `z.object` factory so each discriminated variant can `.merge()` it
 * without losing literal narrowing on `kind`.
 */
const matchIdSchema = z.string().min(1);
const tsSchema = z.string().min(1); // ISO-8601 timestamp; we don't validate format strictly here
// Opaque per viewer and immutable branch. Never an authority revision.
const streamGenerationSchema = z.string().regex(/^[0-9a-f]{32}$/);

/**
 * SessionJoin — first message a client sends after the WebSocket opens.
 * Server uses it to authenticate the player against the match's
 * participants list and to start replay streaming.
 *
 * `lastSeq` is optional and used on reconnect: if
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
  /** The rules this client was built with. A server refuses one without. */
  rulesFingerprint: z.string().min(1).optional(),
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

/**
 * DeliveryAck - a participant's receipt for the highest contiguous
 * viewer-delivery sequence whose projected event reducer completed.
 *
 * The acknowledgement is intentionally delivery-space only: player
 * projections never need to expose an authority sequence to resume.
 */
const DeliveryAckSchema = z.object({
  kind: z.literal('DeliveryAck'),
  matchId: matchIdSchema,
  ts: tsSchema,
  deliverySequence: z.number().int().nonnegative(),
  streamGeneration: streamGenerationSchema.optional(),
});

/**
 * Intent — a player's request to mutate the engine. The server validates
 * (out-of-phase, wrong side, unknown unit, etc.) and either applies +
 * broadcasts the resulting events or replies with an `Error` envelope.
 */
const orderHex = z.object({ q: z.number().int(), r: z.number().int() });
const bombLoad = z.object(bombLoadShape(z.number().int().min(0).max(100)));
export const MoveIntentSchema = z.object({
  kind: z.literal('Move'),
  unitId: z.string().min(1),
  to: orderHex,
  path: z.array(orderHex.strict()).min(1).optional(),
  facing: z.number().int().min(0).max(5),
  movementType: z.string().min(1),
  /** The unit walks backwards. */
  backward: z.boolean().optional(),
  /** Path indexes walked backwards in a move that also goes forwards. */
  backwardHexes: z.array(z.number().int().min(1)).max(100).optional(),
  /** A swarmed vehicle's driver shakes the squad off with this move. */
  shakeOffSwarm: z.literal(true).optional(),
  /** Infantry that gets on or off the vehicle where the move ends. */
  cargo: z
    .object({
      kind: z.enum(['load', 'unload']),
      unitIds: z.array(z.string().min(1)).min(1).max(20),
    })
    .strict()
    .optional(),
  /** A prone unit turns in its hex and does not get up. */
  stayProne: z.literal(true).optional(),
  /** A prone unit gets up carefully. */
  standUpMode: z.literal('careful').optional(),
  hullDownEntryAttempt: z.boolean().optional(),
  goProneAttempt: z.literal(true).optional(),
});

export const StandIntentSchema = z.object({
  kind: z.literal('Stand'),
  unitId: z.string().min(1),
});

export const GoProneIntentSchema = z.object({
  kind: z.literal('GoProne'),
  unitId: z.string().min(1),
});

/** Climb or descend one level. The server works out the altitude and cost. */
export const ChangeAltitudeIntentSchema = z.object({
  kind: z.literal('ChangeAltitude'),
  unitId: z.string().min(1),
  direction: z.enum(['up', 'down']),
});

export const ActivateMovementEnhancementIntentSchema = z.object({
  kind: z.literal('ActivateMovementEnhancement'),
  unitId: z.string().min(1),
  enhancement: z.enum(['MASC', 'Supercharger']),
});

const TorsoTwistIntentSchema = z.object({
  kind: z.literal('TorsoTwist'),
  unitId: z.string().min(1),
  secondaryFacing: z.number().int().min(0).max(5),
});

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
  order: z.enum([...UNIT_ORDERS, ...MOVEMENT_STATE_ORDERS]),
  /** With `detonate`: how many troopers go; all if absent. */
  troopers: z.number().int().positive().optional(),
  /** With `detonate-charges`: the one that explodes; all if absent. */
  charge: z
    .object({ hex: orderHex, damage: z.number().int().positive() })
    .optional(),
});

/** The flight, take-off or landing orders of an aircraft (`IAircraftOrders`). */
export const FlyIntentSchema = z.object({
  kind: z.literal('Fly'),
  unitId: z.string().min(1),
  orders: z
    .object({
      velocity: z.number().int().min(0).max(100),
      altitude: z.number().int().min(0).max(10),
      turns: z
        .array(
          z
            .object({
              afterHexes: z.number().int().min(0).max(100),
              direction: z.enum(['left', 'right']),
            })
            .strict(),
        )
        .max(100)
        .readonly(),
      hexes: z.number().int().min(0).max(100).optional(),
      entry: z
        .object({
          position: orderHex.strict(),
          facing: z.number().int().min(0).max(5),
        })
        .strict()
        .optional(),
      leaveForGood: z.literal(true).optional(),
      bombs: bombLoad.strict().optional(),
      bayBombs: bombLoad.strict().optional(),
      takeOff: z.enum(['runway', 'vertical']).optional(),
      landing: z.enum(['runway', 'vertical']).optional(),
    })
    .strict(),
});

export const C3NetworkIntentSchema = z.object({
  kind: z.literal('ChooseC3Network'),
  unitId: z.string().min(1),
  peerId: z.string().min(1).nullable(),
});

/** Where a unit still on its way is to arrive; null leaves it to the rule. */
export const ArrivalHexIntentSchema = z.object({
  kind: z.literal('ChooseArrivalHex'),
  unitId: z.string().min(1),
  hex: orderHex.strict().nullable(),
});

/** Into the tunnel under the unit; only its side is told of the exit. */
export const EnterTunnelIntentSchema = z.object({
  kind: z.literal('EnterTunnel'),
  unitId: z.string().min(1),
  exit: orderHex.strict(),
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
    .record(z.string().min(1), z.enum(WEAPON_FIRE_MODES))
    .optional(),
  aimedLocation: z.enum(AIMED_LOCATIONS).optional(),
  aimedLocationsByWeaponId: z
    .record(z.string().min(1), z.enum(AIMED_LOCATIONS))
    .optional(),
  calledShots: z
    .record(z.string().min(1), z.enum(CALLED_SHOTS_DIRECTIONS))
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

/** Fire at the woods, the ice or the building in a hex or to light it, artillery at the hex, or the bomb of a flying squad on its own. */
export const HexAttackIntentSchema = z.object({
  kind: z.literal('HexAttack'),
  attackerId: z.string().min(1),
  hex: orderHex.strict(),
  targetKind: z.enum([
    'woods',
    'ice',
    'building',
    'ignite',
    'artillery',
    'micro-bomb',
  ]),
  weaponIds: z.array(z.string().min(1)).min(1),
  /** Artillery fires rounds that follow a TAG mark. */
  homing: z.literal(true).optional(),
  /** Artillery fires this special round. */
  round: z.enum(ARTILLERY_ROUNDS).optional(),
  /** The enemy such a round follows if several are marked. */
  homingTargetId: z.string().min(1).optional(),
  /** Artillery bursts at this enemy, which flies over the hex. */
  flakTargetId: z.string().min(1).optional(),
  /** The unit's other weapons still get a target of their own. */
  keepsFiring: z.literal(true).optional(),
  /** Turn the torso or main turret, and a front turret, before firing. */
  secondaryFacing: TorsoTwistIntentSchema.shape.secondaryFacing.optional(),
  frontTurretFacing: TorsoTwistIntentSchema.shape.secondaryFacing.optional(),
});

/** Fire energy weapons at everyone in hexes the aircraft flew over in a line. */
export const StrafeIntentSchema = z.object({
  kind: z.literal('Strafe'),
  attackerId: z.string().min(1),
  hexes: z.array(orderHex.strict()).min(1).max(5),
  weaponIds: z.array(z.string().min(1)).min(1),
});

/** Drop bombs on hexes the aircraft flew over; it fires at nothing else. */
export const BombIntentSchema = z.object({
  kind: z.literal('Bomb'),
  attackerId: z.string().min(1),
  bombing: z.enum(['dive-bomb', 'altitude-bomb']),
  drops: z
    .array(bombLoad.extend({ hex: orderHex.strict() }).strict())
    .min(1)
    .max(100),
});

export const PhysicalIntentSchema = z.object({
  kind: z.literal('Physical'),
  attackerId: z.string().min(1),
  targetId: z.string().min(1),
  attackType: z.enum(SUPPORTED_PHYSICAL_ATTACK_TYPES),
  limb: z.enum(PHYSICAL_ORDER_LIMBS).optional(),
  /** Swung with both hands (Zweihander). */
  twoHandedZweihander: z.literal(true).optional(),
});

export const RequestSpotIntentSchema = z.object({
  kind: z.literal('RequestSpot'),
  unitId: z.string().min(1),
  targetId: z.string().min(1),
});

export const PassIntentSchema = z.object({
  kind: z.literal('Pass'),
  unitId: z.string().min(1),
});
export type IPassIntent = z.infer<typeof PassIntentSchema>;

export const AdvancePhaseIntentSchema = z.object({
  kind: z.literal('AdvancePhase'),
  firstMover: z.enum(GameSide).optional(),
  /** The phase the player asked to end; the host ends no other one. */
  from: z
    .object({ turn: z.number().int(), phase: z.enum(GamePhase) })
    .optional(),
});
export type IAdvancePhaseIntent = z.infer<typeof AdvancePhaseIntentSchema>;

export const ConcedeIntentSchema = z.object({
  kind: z.literal('Concede'),
  // Typed by its values: callers write the wire word, 'player'.
  side: z.enum(GameSide) as z.ZodType<`${GameSide}`>,
});

export const HostedConcedeIntentSchema = ConcedeIntentSchema.extend({
  /** A delayed proposal must never count as confirmation of a loss. */
  proposalOnly: z.literal(true).optional(),
  /** The private proposal this player saw when answering. */
  proposalNumber: z.number().int().positive().optional(),
});

/** GmCorrection: host only. Sets a value in the battle, on either side. */
export const GmCorrectionIntentSchema = z.object({
  kind: z.literal('GmCorrection'),
  correction: gmCorrectionOrderSchema,
});

/** A custom objective's result (`objectives/customVictory.ts`). */
export const DeclareResultIntentSchema = z.object({
  kind: z.literal('DeclareResult'),
  /** True answers a claim, false offers a draw. Older guests omit this flag. */
  answer: z.boolean().optional(),
  /** For agreement, count this side's offers of this result. For a null
   * winner, count all public proposals because the order names no result. */
  proposalNumber: z.number().int().positive().optional(),
  /** The side answering. Absent: a game master's ruling, or one person alone. */
  side: z.enum(['player', 'opponent']).optional(),
  /** Null refuses the other side's claim or takes back one's own. */
  winner: z.enum(['player', 'opponent', 'draw']).nullable(),
});

export const EjectIntentSchema = z.object({
  kind: z.literal('Eject'),
  unitId: z.string().min(1),
});

export const WithdrawIntentSchema = z.object({
  kind: z.literal('Withdraw'),
  unitId: z.string().min(1),
  edge: z.enum(['north', 'south', 'east', 'west']),
});

/**
 * The game master of a match with hidden information tells the other side
 * where a unit is and how much they know of it. Only a host who holds no side
 * may send it.
 */
const RevealUnitIntentSchema = z.object({
  kind: z.literal('RevealUnit'),
  unitId: z.string().min(1),
  detail: z.enum(FOG_DETAILS),
  toSide: z.enum(GameSide).optional(),
});

/**
 * Lobby intents drive seat occupancy / readiness / launch. They share
 * the same `Intent` envelope as engine intents — the server's intent
 * dispatcher routes by `kind` to either the engine handler or
 * the lobby handler.
 *
 * Authorization: `ReassignSeat`, `SetAiSlot`, `SetHumanSlot`, and
 * `LaunchMatch` are host-only and the host check happens in the
 * dispatcher (the per-socket `playerId` from auth is compared to
 * `meta.hostPlayerId`). `OccupySeat`/`LeaveSeat`/`SetReady` are
 * scoped to the requesting player.
 */
const OccupySeatIntentSchema = z.object({
  kind: z.literal('OccupySeat'),
  slotId: z.string().min(1),
});

const LeaveSeatIntentSchema = z.object({
  kind: z.literal('LeaveSeat'),
  slotId: z.string().min(1),
});

const ReassignSeatIntentSchema = z.object({
  kind: z.literal('ReassignSeat'),
  slotId: z.string().min(1),
  toSide: z.string().min(1),
  toSeat: z.number().int().positive(),
});

const SetAiSlotIntentSchema = z.object({
  kind: z.literal('SetAiSlot'),
  slotId: z.string().min(1),
  aiProfile: z.string().min(1).optional(),
});

const SetHumanSlotIntentSchema = z.object({
  kind: z.literal('SetHumanSlot'),
  slotId: z.string().min(1),
});

const SetReadyIntentSchema = z.object({
  kind: z.literal('SetReady'),
  slotId: z.string().min(1),
  ready: z.boolean(),
});

/**
 * With hidden information: the unit of one of the sender's own seats, or of a computer
 * seat when the sender is the host and plays no side. Only the sender is ever
 * told what it was.
 */
const PickUnitIntentSchema = z.object({
  kind: z.literal('PickUnit'),
  slotId: z.string().min(1),
  unit: UnitPickSchema,
});

const LaunchMatchIntentSchema = z.object({
  kind: z.literal('LaunchMatch'),
});

/**
 * MarkSeatAi: the computer plays the units of an awaited seat until its player
 * is back. Like the two orders below it is an answer of one player: it takes
 * effect once everybody who decides has given the same (`awayDeciders`).
 */
const MarkSeatAiIntentSchema = z.object({
  kind: z.literal('MarkSeatAi'),
  slotId: z.string().min(1),
  aiProfile: z.string().min(1).optional(),
});

/**
 * TakeOver: a teammate commands the units of an awaited seat until its player
 * is back. `playerId` names the teammate; absent, it is the sender. In a co-op
 * mission only the host sends it, for themselves and with effect at once.
 */
const TakeOverIntentSchema = z.object({
  kind: z.literal('TakeOver'),
  slotId: z.string().min(1),
  playerId: z.string().min(1).optional(),
});

/** How long a connected player has to show that they are there. */
export const AWAY_QUESTION_MS = 30_000;

/** After an answer nobody may ask about the same player again for so long. */
export const AWAY_ANSWERED_MS = 120_000;

/**
 * How long a lost connection of a hosted match may take to come back. The
 * battle waits at once, but until then the player counts as here.
 */
export const RECONNECTING_MS = 20_000;

/** The `standIn` of a vote with which a player gives up for their own side. */
export const GIVES_UP = 'gives-up';

/**
 * MarkAway: the player of the seat is connected but seems not to be at their
 * page. They are asked first, and are away only when they do nothing in time.
 */
const MarkAwayIntentSchema = z.object({
  kind: z.literal('MarkAway'),
  slotId: z.string().min(1),
});

/** EndAway: the sender is back. Every other order of theirs says so too. */
const EndAwayIntentSchema = z.object({ kind: z.literal('EndAway') });

/**
 * DeclineConcede: takes back a proposal to give up for `side`, the sender's own
 * or a teammate's. `Concede` proposes it, or agrees to it, while teammates
 * who are here still fight.
 */
const DeclineConcedeIntentSchema = z.object({
  kind: z.literal('DeclineConcede'),
  proposalNumber: z.number().int().positive().optional(),
  side: z.string().min(1),
});

/**
 * ForfeitMatch: only the host of a co-op mission in progress, whose side then
 * loses. Between players nobody can make another side lose.
 */
const ForfeitMatchIntentSchema = z.object({
  kind: z.literal('ForfeitMatch'),
});

/**
 * Player-safe rewind REQUEST. Derives no combat event: the host
 * records it for GM review. A rewind CUT (targetRevision on any
 * other kind) is GM-only and belongs on the commit route.
 */
const RewindRequestIntentSchema = z.object({
  kind: z.literal('RewindRequest'),
  targetRevision: z.number().int().nonnegative(),
  reason: z.string().min(1),
});

export const IntentPayloadSchema = z.discriminatedUnion('kind', [
  MoveIntentSchema,
  StandIntentSchema,
  GoProneIntentSchema,
  ChangeAltitudeIntentSchema,
  ActivateMovementEnhancementIntentSchema,
  TorsoTwistIntentSchema,
  ClearTurretJamIntentSchema,
  ClearWeaponJamIntentSchema,
  SwitchStealthArmorIntentSchema,
  SwitchEquipmentIntentSchema,
  UnitOrderIntentSchema,
  FlyIntentSchema,
  C3NetworkIntentSchema,
  ArrivalHexIntentSchema,
  EnterTunnelIntentSchema,
  AttackIntentSchema,
  HexAttackIntentSchema,
  StrafeIntentSchema,
  BombIntentSchema,
  PhysicalIntentSchema,
  RequestSpotIntentSchema,
  AdvancePhaseIntentSchema,
  PassIntentSchema,
  HostedConcedeIntentSchema,
  GmCorrectionIntentSchema,
  DeclareResultIntentSchema,
  EjectIntentSchema,
  WithdrawIntentSchema,
  RevealUnitIntentSchema,
  OccupySeatIntentSchema,
  LeaveSeatIntentSchema,
  ReassignSeatIntentSchema,
  SetAiSlotIntentSchema,
  SetHumanSlotIntentSchema,
  SetReadyIntentSchema,
  PickUnitIntentSchema,
  LaunchMatchIntentSchema,
  MarkSeatAiIntentSchema,
  MarkAwayIntentSchema,
  EndAwayIntentSchema,
  DeclineConcedeIntentSchema,
  TakeOverIntentSchema,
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
 * Legacy hosts refuse duplicate ids. The schema admits older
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
 * Client and server send independent keepalives every 20 seconds. The client
 * also sends each of the server's back with its `ts`, once it has handled all
 * that came before it.
 * A caught-up client also uses an inbound heartbeat to retry confirmed
 * orders whose journal publication is pending.
 */
const HeartbeatSchema = z.object({
  kind: z.literal('Heartbeat'),
  matchId: matchIdSchema,
  ts: tsSchema,
});
/**
 * A battle server also says what this ONE connection should hold: the highest
 * delivery number handed to it, and which stream its player is entitled to.
 * A frame lost on a live connection is otherwise noticed only with the next
 * one, and after the last one there is none. Both facts are the viewer's own:
 * they count no hidden event and no other connection, and they come at the
 * fixed interval whatever happened. Absent on the campaign socket.
 */
const ServerHeartbeatSchema = HeartbeatSchema.extend({
  deliverySequence: z.number().int().nonnegative().optional(),
  streamGeneration: streamGenerationSchema.optional(),
});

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
  /** This window confirms each view after installing it, in either role. */
  guestViews: z.literal(true).optional(),
});

export const CampaignProposalSchema = z.object({
  kind: z.literal('CampaignProposal'),
  matchId: matchIdSchema,
  ts: tsSchema,
  playerId: z.string().min(1),
  proposal: z.unknown(),
});

export const CampaignDecisionSchema = z.object({
  kind: z.literal('CampaignDecision'),
  matchId: matchIdSchema,
  ts: tsSchema,
  playerId: z.string().min(1),
  proposalId: z.string().min(1),
  decision: z.enum(['approve', 'veto']),
});

const CoopBattleConsequencesSchema = z.object({
  campaignId: z.string().min(1),
  matchId: z.string().min(1),
  outcomeVersion: z.number().int().positive().optional(),
  fundsDelta: z.number().finite(),
  fundsReason: z.string().min(1),
  salvageValue: z.number().finite().nonnegative(),
  rosterChanges: z.array(rosterUnitSchema).readonly(),
});

const CampaignReconcileBattleIntentSchema = z.object({
  kind: z.literal('ReconcileBattle'),
  campaignId: z.string().min(1),
  intentId: z.string().min(1),
  payload: CoopBattleConsequencesSchema,
});

/**
 * Host-only GM funds intervention (roadmap unit U92): an approval's id, its
 * public summary (at least one non-space character) and a signed whole
 * C-bill delta. It is only on the host-intent frame, never in
 * `CampaignIntentSchema`, so no guest path parses it.
 */
const CampaignApplyGmInterventionIntentSchema = z.object({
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

const CampaignParticipationPayloadSchema = z
  .object({
    missionId: z.string().min(1),
    /** Only a player who stays in Command HQ may bring no force. */
    forceId: z.string().min(1).optional(),
    choice: CampaignParticipationChoiceSchema,
  })
  .strict();
export type ICampaignParticipationPayload = z.infer<
  typeof CampaignParticipationPayloadSchema
>;

const percentSchema = z.number().int().min(0).max(100);

/** What the host chose for the battle, for the others to read. */
const missionHostChoicesShape = {
  /** The words for the ground; a board name has up to 100. */
  ground: z.string().min(1).max(120).optional(),
  /**
   * The climate behind those words, where the host chose one: the site, map and
   * conditions follow from it. Here and below a word this app does not know
   * reads as none, so that the pick beside it still counts.
   */
  climate: z.enum(SITE_CLIMATES).optional().catch(undefined),
  /** What is hidden of the enemy; absent: nothing, or an app that says less. */
  hidden: z.enum(FOG_DETAILS).optional().catch(undefined),
  /**
   * The battle the host is setting up, which `ground`, `climate` and `hidden`
   * are about, as a contract can have several. Absent: a mission without them,
   * or an older app.
   */
  battleId: z.string().min(1).optional(),
  /**
   * The battle other forces arrive later in, and how many have rolled. The rest
   * depends on who commands: a guest cannot read the pilots that decide it.
   */
  later: z
    .object({
      battleId: z.string().min(1),
      rolled: z.number().int().nonnegative(),
      /** Turns the commander's Strategy takes off. */
      sooner: z.number().int().nonnegative(),
      /** How each force's roll can end, by force. */
      chances: z.record(
        z.string().min(1),
        z.object({
          onTime: percentSchema,
          late: percentSchema,
          caught: percentSchema,
          turnedBack: percentSchema,
        }),
      ),
    })
    .optional(),
};
export type MissionHostChoices = z.infer<
  z.ZodObject<typeof missionHostChoicesShape>
>;

export const CampaignParticipationSchema = z.object({
  kind: z.literal('CampaignParticipation'),
  matchId: matchIdSchema,
  ts: tsSchema,
  playerId: z.string().min(1),
  /** The player the pick is for, when the game master makes it for them. */
  forPlayerId: z.string().min(1).optional(),
  /** Sent on opening the page: keeps the pick that already stands. */
  asDefault: z.boolean().optional(),
  // These count only from the host, with their own pick.
  ...missionHostChoicesShape,
  participation: CampaignParticipationPayloadSchema,
});

/**
 * The revision a client has been handed. A frame naming `appliedView` is
 * refused, not stripped down to a numeric acknowledgement.
 */
const CampaignAckSchema = z.object({
  kind: z.literal('CampaignAck'),
  matchId: matchIdSchema,
  ts: tsSchema,
  playerId: z.string().min(1),
  campaignId: z.string().min(1),
  revision: z.number().int().nonnegative(),
  appliedView: z.never().optional(),
});

// A per-socket receipt names no sequence, private change or grant cursor.
const guestViewId = z.string().min(1).max(64);
const CampaignViewAppliedSchema = z.strictObject({
  kind: z.literal('CampaignViewApplied'),
  matchId: matchIdSchema,
  ts: tsSchema,
  playerId: z.string().min(1),
  campaignId: z.string().min(1),
  viewId: guestViewId,
});

const CampaignSyncClientKindSchema = z.enum([
  'CampaignJoin',
  'CampaignGrantJoin',
  'CampaignGrantAck',
  'CampaignProposal',
  'CampaignDecision',
  'CampaignHostIntent',
  'CampaignParticipation',
  'CampaignAck',
  'CampaignViewApplied',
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
  // Inquiry has no order payload and cannot enter the command dispatcher.
  z.strictObject({
    kind: z.literal('OrderInquiry'),
    matchId: matchIdSchema,
    ts: tsSchema,
    intentId: z.string().min(1).max(128),
  }),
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
  CampaignViewAppliedSchema,
]);
export type IClientMessage = z.infer<typeof ClientMessageSchema>;
export type ICampaignClientMessage = Extract<
  IClientMessage,
  { kind: 'Heartbeat' | CampaignSyncClientKind }
>;

export function isCampaignClientMessage(
  message: IClientMessage,
): message is ICampaignClientMessage {
  return (
    message.kind === 'Heartbeat' ||
    CampaignSyncClientKindSchema.safeParse(message.kind).success
  );
}

/**
 * Where the last rewind of a battle led: the turn and phase it goes on from,
 * and when the game master went back, which also tells two rewinds apart. The
 * same for every viewer, so it says nothing about hidden units.
 */
const WentBackToSchema = z.object({
  turn: z.number().int().nonnegative(),
  phase: z.enum(GamePhase),
  at: tsSchema,
});
export type IWentBackTo = z.infer<typeof WentBackToSchema>;

/**
 * ReplayStart / ReplayChunk / ReplayEnd — the replay stream the server
 * sends right after a successful `SessionJoin`. The chunked shape lets
 * us stream large match histories without a single megabyte payload.
 */
const ReplayStartSchema = z.object({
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
  /** Present once the battle was rewound. An older page ignores it. */
  wentBackTo: WentBackToSchema.optional(),
});
export type IReplayStart = z.infer<typeof ReplayStartSchema>;

/**
 * ReplayChunk — one batch of historical events. We keep `events` as
 * unknown[] at the wire layer because the engine's `IGameEvent` shape is
 * a deeply nested discriminated union we don't want to re-validate per
 * message; the client trusts the server's invariants and casts.
 */
const ReplayChunkSchema = z.object({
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

const ReplayEndSchema = z.object({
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

export const ErrorCodeSchema = z.enum([
  'BAD_ENVELOPE',
  'PROTOCOL_VIOLATION',
  'INVALID_INTENT',
  'UNKNOWN_INTENT',
  'UNKNOWN_MATCH',
  'AUTH_REJECTED',
  'STORE_FAILURE',
  'INTERNAL_ERROR',
  // Engine-mutating intent rejected because the match is
  // paused waiting for a player (or for somebody who
  // stands in for them).
  'MATCH_PAUSED',
  // Intent integrity defenses.
  // RATE_LIMITED: the connection exceeded its per-connection
  //   token-bucket intent budget. Non-fatal — the connection stays
  //   open and no event is appended.
  // DUPLICATE_INTENT: an intent whose `intentId` the server has
  //   already accepted for this match was re-sent — a replayed
  //   envelope cannot re-trigger an action.
  'RATE_LIMITED',
  'DUPLICATE_INTENT',
  // Campaign progression refused until every retained participant has
  // acknowledged the campaign event-log head.
  'CAMPAIGN_NOT_CONVERGED',
  // An engine-mutating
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
  // Recovery refused this match's authority and
  // quarantined the session. Distinct from UNKNOWN_MATCH so a known
  // corrupt match is not described as missing.
  'MATCH_QUARANTINED',
  // The server is fighting this battle itself, because its host settled it.
  'MATCH_SETTLING',
  // The host ended this co-op campaign session. Final for the session: a
  // client leaves it instead of reconnecting. Distinct from UNKNOWN_MATCH
  // so a player who was away learns what happened.
  'CAMPAIGN_SESSION_ENDED',
]);
export type IErrorCode = z.infer<typeof ErrorCodeSchema>;

/** Reason of an `INTERNAL_ERROR` Close: the match is stored but could not be
 * read. The client tries again. */
export const MATCH_LOAD_FAILED = 'match-load-failed';

/** The same, when what is stored was read and is not valid JSON. */
export const MATCH_RECORD_UNREADABLE = 'match-record-unreadable';

/** The command committed. Request its publication using the original envelope. */
export const RETRY_COMMITTED_ORDER = 'retry-committed-order';

/** Admission was unavailable. This conveys no receipt or membership facts.
 * Only a previously confirmed commit can continue its publication retry. */
export const RETRY_PENDING_ADMISSION = 'retry-pending-admission';

/**
 * Error — typed error frame. `code` is a stable string so clients can branch
 * on it; `reason` is a human-readable detail. The connection stays open unless
 * the server also follows up with `Close`. `intentId` correlates the error back
 * to the rejected `Intent` envelope, so a client can say which action was
 * rejected.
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

/**
 * Close — server-initiated terminal frame. After this, the server will
 * drop the underlying socket. Clients should not attempt to reconnect
 * for the same match unless `code` is `STORE_FAILURE` or transient.
 */
const CloseSchema = z.object({
  kind: z.literal('Close'),
  matchId: matchIdSchema,
  ts: tsSchema,
  code: ErrorCodeSchema.optional(),
  reason: z.string().optional(),
});

/**
 * What the players of a running battle have agreed about those who are away,
 * and about giving up. Stored with the match, so that a restart asks nobody
 * twice.
 */
const AwayStateSchema = z.object({
  /** Players who are away although their page is connected. */
  marked: z.array(z.string().min(1)),
  /** Answers given while others who decide have not given the same yet. */
  votes: z.array(
    z.object({
      slotId: z.string().min(1),
      by: z.string().min(1),
      /**
       * Who should play the seat; null: its player counts as away. `GIVES_UP`
       * with the seat of the voter: told to that side alone.
       */
      standIn: z.string().min(1).nullable(),
      /** Only for a concession. Older votes are the first proposal. */
      proposalNumber: z.number().int().positive().optional(),
    }),
  ),
  /**
   * Connected players who are asked whether they are there, for at most
   * `AWAY_QUESTION_MS`. Never stored.
   */
  asked: z.array(z.string().min(1)).optional(),
  /** Players who answered in the last `AWAY_ANSWERED_MS`. Never stored. */
  answered: z.array(z.string().min(1)).optional(),
  /**
   * Players whose connection was lost in the last `RECONNECTING_MS`. They
   * still count as here. Never stored.
   */
  reconnecting: z.array(z.string().min(1)).optional(),
});
export type IAwayState = z.infer<typeof AwayStateSchema>;

/**
 * LobbyUpdated — broadcast to all sockets in the match
 * whenever the seats array or status changes (occupy, leave, reassign,
 * AI toggle, ready, launch). Joiners haven't built an
 * `InteractiveSession` yet but still need to render the lobby grid, so
 * this envelope is intentionally separate from `Event`.
 */
/** Who does what in the battle, as the server judges it before the start. */
const MatchRolesSchema = z.object({
  /** Who may show a side a hidden unit by hand. */
  reveals: z.array(PlayerRefSchema),
  /** Who may take the battle back, and so leads it. Nobody: the app referees. */
  goesBack: z.array(PlayerRefSchema),
  /** Set when the secrets are on the computer of somebody who plays. */
  secrets: z.object({ computerOf: PlayerRefSchema }).optional(),
  /** Who can settle this objective once the seats are filled. */
  result: z.enum(['rules', 'host', 'agreement']).optional(),
  /** Why this setup needs a change before the host can launch. */
  launchRefusal: z.string().optional(),
  /** Only this computer keeps the running battle. */
  onlyCopyOn: PlayerRefSchema.optional(),
});
export type IMatchRoles = z.infer<typeof MatchRolesSchema>;

export const LobbyUpdatedSchema = z.object({
  kind: z.literal('LobbyUpdated'),
  matchId: matchIdSchema,
  ts: tsSchema,
  intentId: z.string().min(1).optional(),
  seats: z.array(MatchSeatSchema),
  status: z.enum(MATCH_STATUSES),
  hostPlayerId: z.string().min(1),
  /** Who hosted first. Absent while the host role has never moved. */
  firstHostPlayerId: z.string().min(1).optional(),
  /** What the host set up. Absent after the launch and from older servers. */
  match: z
    .object({
      mapRadius: z.number(),
      /** The ready-made terrain it is fought on; absent on open ground. */
      terrain: z.enum(TerrainPreset).optional(),
      mapNumber: mapNumberSchema.optional(),
      /**
       * Names a board (`hashHexes`). The board is too large to send with every
       * change; a player with a seat reads it once from the stored match.
       */
      boardHash: z.string().min(1).optional(),
      /** What it is about, when that puts a road on the map. */
      mission: encounterMissionSchema.optional(),
      /** What decides the battle, in the words the battle uses. */
      goal: z.string(),
      /** The battle rules the host changed, by name. */
      rules: z.array(z.string()),
      /** Names of the units each seat starts with, by slot id. */
      units: z.record(z.string(), z.array(z.string())),
      /** Set when the sides do not see everything about each other. */
      hiddenInformation: z.literal(true).optional(),
      /**
       * Set when the players choose their own units here. What somebody chose,
       * and that they did, goes only to them (`OwnPicks`).
       */
      choosesUnits: z.literal(true).optional(),
      /** Absent in co-op play. */
      roles: MatchRolesSchema.optional(),
      /** How many units one player may bring. Absent: one. */
      unitsPerPlayer: z.number().int().positive().optional(),
    })
    .optional(),
  /**
   * Seats whose player has no connection to the match, in the lobby and in the
   * battle. Absent when every seated player is connected. Never stored.
   */
  disconnectedSlots: z.array(z.string().min(1)).optional(),
  /** Absent while nobody is marked as away and nothing is asked. */
  away: AwayStateSchema.optional(),
});
export type ILobbyUpdated = z.infer<typeof LobbyUpdatedSchema>;

/**
 * The units one player chose in a lobby whose players choose their own. Sent
 * to that player's connections alone, never broadcast.
 */
const OwnPicksSchema = z.object({
  kind: z.literal('OwnPicks'),
  matchId: matchIdSchema,
  ts: tsSchema,
  /**
   * By slot id: the player's own seats, or the computer's for a host who
   * plays no side.
   */
  units: z.record(z.string(), UnitPickSchema),
});
export type IOwnPicks = z.infer<typeof OwnPicksSchema>;

/**
 * Why the server paused a match. One code per pause cause:
 *   - `peer-pending`: a player, or the game master of a hosted match, is
 *     away. Only a co-op mission waits with a time.
 *   - `gm-absent`: the campaign GM of a co-op mission is not connected.
 *   - `opponent-fault`: the server-driven co-op opponent stopped after
 *     an error.
 * A fixed code only: no infrastructure detail ever rides on it.
 */
const MatchPauseReasonSchema = z.enum([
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
const MatchPausedSchema = z.object({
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
 * somebody else plays for them). Pairs with `MatchPaused`.
 */
const MatchResumedSchema = z.object({
  kind: z.literal('MatchResumed'),
  matchId: matchIdSchema,
  ts: tsSchema,
});

/**
 * HostMigrated — broadcast when the player holding `hostPlayerId` loses their
 * connection and the server promotes a surviving connected human seat
 * to host so privileged operations remain available. The match does
 * NOT abort — authority always lived on the server, so this is a
 * privilege reassignment, not a state transfer. `previousHostPlayerId`
 * lets the UI explain the change ("X dropped — Y is now host").
 *
 * `reason: 'first-host-returned'`: the first host came back in time and has
 * the role again. A first host who comes back too late gets one frame without
 * a reason, for them alone, that names the current host.
 */
const HostMigratedSchema = z.object({
  kind: z.literal('HostMigrated'),
  matchId: matchIdSchema,
  ts: tsSchema,
  previousHostPlayerId: z.string().min(1),
  hostPlayerId: z.string().min(1),
  reason: z.literal('first-host-returned').optional(),
});

const CampaignSnapshotMessageSchema = z.object({
  kind: z.literal('CampaignSnapshot'),
  matchId: matchIdSchema,
  viewId: guestViewId.optional(),
  ts: tsSchema,
  event: CampaignEventEnvelopeSchema,
});
export type ICampaignSnapshotMessage = z.infer<
  typeof CampaignSnapshotMessageSchema
>;

export const CampaignEventMessageSchema = z.object({
  kind: z.literal('CampaignEvent'),
  matchId: matchIdSchema,
  viewId: guestViewId.optional(),
  ts: tsSchema,
  event: CampaignEventEnvelopeSchema,
});
export type ICampaignEventMessage = z.infer<typeof CampaignEventMessageSchema>;

const CampaignProposalMessageSchema = z.object({
  kind: z.literal('CampaignProposal'),
  matchId: matchIdSchema,
  ts: tsSchema,
  proposal: z.unknown(),
});

const CampaignDecisionMessageSchema = z.object({
  kind: z.literal('CampaignDecision'),
  matchId: matchIdSchema,
  ts: tsSchema,
  proposalId: z.string().min(1),
  result: z.unknown(),
});

const CampaignParticipationMessageSchema = z.object({
  kind: z.literal('CampaignParticipation'),
  matchId: matchIdSchema,
  ts: tsSchema,
  playerId: z.string().min(1),
  role: CampaignSyncRoleSchema,
  // On the host's pick only.
  ...missionHostChoicesShape,
  participation: CampaignParticipationPayloadSchema,
});

/**
 * CampaignRulesChanged: the campaign's public battle rules changed in a
 * committed save, or a member reviewed them. It carries no rules, sequence or revision, so it applies
 * and acknowledges nothing; a client only re-reads the rules over its
 * authenticated route. Players can be withheld the save's snapshot.
 */
const CampaignRulesChangedMessageSchema = z.strictObject({
  kind: z.literal('CampaignRulesChanged'),
  matchId: matchIdSchema,
  ts: tsSchema,
});

/**
 * CampaignForcesChanged: which units a force holds, who commands it, or the
 * House or Clan the campaign serves changed in a committed save. As bare as `CampaignRulesChanged`, for the same
 * reason: a guest reads the saved campaign again.
 */
const CampaignForcesChangedMessageSchema = z.strictObject({
  kind: z.literal('CampaignForcesChanged'),
  matchId: matchIdSchema,
  viewId: guestViewId.optional(),
  ts: tsSchema,
});

/**
 * GameMasterActed: the game master did something guests may not see. This is
 * all they are told; the frame must never carry more.
 */
const GameMasterActedMessageSchema = z.strictObject({
  kind: z.literal('GameMasterActed'),
  matchId: matchIdSchema,
  ts: tsSchema,
});

/** A private receipt. Event ranges and server-side request fingerprints
 * remain on the host, including when the command's events are concealed. */
export const OrderResultSchema = z.enum([
  'accepted',
  'refused',
  'missed',
  'undone',
  'unconfirmed',
]);

const IntentAckSchema = z.object({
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
  z.strictObject({
    kind: z.literal('OrderStatus'),
    matchId: matchIdSchema,
    ts: tsSchema,
    intentId: z.string().min(1).max(128),
    result: OrderResultSchema,
    reason: z.string().optional(),
  }),
  ServerHeartbeatSchema,
  ErrorMessageSchema,
  CloseSchema,
  LobbyUpdatedSchema,
  OwnPicksSchema,
  MatchPausedSchema,
  MatchResumedSchema,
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
  CampaignForcesChangedMessageSchema,
  GameMasterActedMessageSchema,
]);
export type IServerMessage = z.infer<typeof ServerMessageSchema>;
export type CampaignGuestView = Extract<
  IServerMessage,
  { kind: 'CampaignSnapshot' | 'CampaignEvent' | 'CampaignForcesChanged' }
>;

/**
 * Heartbeat interval: server sends one every 20s.
 * Missed-heartbeat timeout: 60s without an inbound message = treat the
 * connection as dead. The 3x ratio absorbs a one-tick TCP retransmit
 * blip without a false positive.
 */
export const HEARTBEAT_INTERVAL_MS = 20_000;
export const HEARTBEAT_TIMEOUT_MS = 60_000;
/** A socket that has not opened after this long is given up for a new one. */
export const SOCKET_OPEN_TIMEOUT_MS = 10_000;

/**
 * Reconnect waits: they double up to the steady pace of RECONNECT_MAX_MS.
 * Used by `reconnector.ts`.
 */
export const RECONNECT_INITIAL_MS = 500;
export const RECONNECT_MAX_MS = 10_000;
export const RECONNECT_MULTIPLIER = 2;

/**
 * How long a co-op mission waits before a teammate commands the units of a
 * missing player, and how long a host who left can still get the role back.
 * A hosted battle waits without a time.
 */
export const RECONNECT_GRACE_MS = 60_000;

/**
 * Replay chunk size. Long matches can accrue thousands of
 * events; chunking the replay payload avoids one huge socket frame.
 */
export const REPLAY_CHUNK_SIZE = 64;

/**
 * Per-connection intent rate-limit budget (token bucket).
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
 * Bound on the
 * per-match accepted-intent-id set used for replay-attack detection.
 * The set only needs to cover the window an attacker could realistically
 * replay within; once it exceeds this size the oldest ids are evicted
 * (a replay older than `INTENT_REPLAY_WINDOW` events is no longer a
 * meaningful attack — the game state has moved far past it).
 */
export const INTENT_REPLAY_WINDOW = 2048;

/**
 * Stamp `ts` once at the call site; helps tests inject a fixed clock
 * without monkey-patching `Date.now`.
 */
export function nowIso(): string {
  return new Date().toISOString();
}
