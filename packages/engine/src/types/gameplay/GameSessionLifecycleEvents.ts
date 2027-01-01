/**
 * Game session lifecycle event payloads
 */

import type { ITunnel } from '@/types/battlefield/Tunnel';
import type { IBattleMission } from '@/types/scenario/BattleMission';
import type { IObjectiveMarker } from '@/types/scenario/ScenarioInterfaces';
import type { IC3NetworkState } from '@/utils/gameplay/c3Network';

import type { GamePhase, GameSide } from './GameSessionCoreTypes';
import type { IRepresentedGroundObjectState } from './GameSessionGroundObjectEvents';
import type { IRepresentedMinefieldState } from './GameSessionStateTypes';
import type { IGameConfig, IGameUnit } from './GameSessionUnitTypes';
import type { ReplayFidelityVersion } from './ReplayFidelityVersion';
import type { IHexTerrain } from './TerrainTypes';

/**
 * Encounter snapshot stamped onto `IGameCreatedPayload.encounterMeta` at
 * session creation by `EncounterService.launchEncounter` (and the
 * pre-battle launch handlers). Snapshot semantics — once written, this
 * shape reflects what the encounter looked like AT LAUNCH; subsequent
 * encounter-row mutations (rename, force re-assignment, deletion) do
 * NOT alter historical replay rows.
 *
 * Read by `packages/server/src/lib/replay-library/backfill-scan.ts` when rebuilding the
 * manifest from disk so an Encounter row can render its encounter
 * name + template + force summaries without resolving any external
 * references ("the manifest entry is a
 * snapshot — the source forces may have been deleted by the time the
 * user opens the replay").
 *
 * `templateType` is `null` for free-form / custom encounters where the
 * user did not apply one of the four `ScenarioTemplateType` presets;
 * the Library row falls back to the literal "Custom" label.
 *
 * `playerForceSummary` / `opponentSummary` are pre-rendered strings
 * (e.g. `"Lance Alpha (4500 BV, 4 units)"` or `"Generated Lance (~3000
 * BV)"`) — keeping them as strings means the Library row never needs a
 * formatter and stale force ids cannot break rendering.
 *
 * The field type uses `string | null` for `templateType` rather than
 * the typed `ScenarioTemplateType` enum so this interface stays
 * importable from contexts that don't pull in the encounter package
 * (e.g. the lifecycle event-builder). The actual runtime value is
 * always either a `ScenarioTemplateType` literal or `null`.
 */
export interface IEncounterMeta {
  readonly encounterId: string;
  readonly encounterName: string;
  readonly templateType: string | null;
  readonly playerForceSummary: string;
  readonly opponentSummary: string;
}

/**
 * Game created event payload.
 */
export interface IGameCreatedPayload {
  /** Producer-rules version; absent historical values read as 1 without backfill. */
  readonly replayFidelityVersion?: ReplayFidelityVersion;
  /**
   * The order of play. Producer 4 requires `alternating` and producer 5 either
   * name; a producer 3 battle has six phases and cannot carry it. A version
   * edit alone cannot opt an older save in.
   */
  readonly turnSequence?: 'alternating' | 'six-phase';
  /**
   * The producer resolves each declaration as it makes it: its log holds no
   * PhaseChanged and no lock event, and movement heat arrives with the Heat
   * phase. The automatic runner sets this; older logs do not carry it.
   */
  readonly directResolution?: true;
  /**
   * A battle fought in the dark that plays searchlights (`searchlights.ts`).
   * A battle recorded before them does not carry it.
   */
  readonly searchlights?: true;
  /**
   * A torso goes with the armor of both arcs (`torsoLoss.ts`). A battle
   * recorded before this does not carry it.
   */
  readonly wholeTorsoLoss?: true;
  /**
   * A melee hit counts once in the damage of its phase, on the locations it
   * lands on. An alternating battle and the automatic runner always count so. A
   * battle recorded before this counts the attack's total as well.
   */
  readonly meleeDamageOnce?: true;
  /**
   * A ground move sets its mines off hex by hex (`gameSessionMoveMines.ts`). In
   * a battle recorded before this they go off after the whole move. Every
   * battle says so, mined or not: the field must not tell of hidden mines.
   */
  readonly minesMetOnTheWay?: true;
  /**
   * A battle in caustic or poisonous air, which gets at the people behind a
   * hole and wears down those outside (`hullBreach.ts`). In one recorded before
   * this it only made hits on platoons worse.
   */
  readonly badAirGetsIn?: true;
  /**
   * The heat of a move joins the unit's heat in the Heat phase
   * (`movement/declaredHeat.ts`). A battle recorded before this adds it with
   * the move; one with `directResolution` always waited.
   */
  readonly movementHeatWaits?: true;
  /** New hidden battles measure sensor range along an aircraft's flight. */
  readonly flightSight?: true;
  /** Game configuration */
  readonly config: IGameConfig;
  /** Participating units */
  readonly units: readonly IGameUnit[];
  /**
   * Non-default initial map terrain/elevation seed. Omitted for flat
   * clear maps so legacy/event-light sessions keep their compact seed.
   */
  readonly hexTerrain?: readonly IHexTerrain[];
  /** Only in a battle with the rule `mekstation_tunnels` on a map that has some. */
  readonly tunnels?: readonly ITunnel[];
  /**
   * Explicit session-authored C3/C3i network snapshot. Carried on the seed
   * event so replay/deriveState can reconstruct authored network formation
   * without re-running producer-side assignment logic.
   */
  readonly c3Network?: IC3NetworkState;
  /**
   * Encounter snapshot stamped at
   * session creation when the session originated from
   * `EncounterService.launchEncounter` (or a pre-battle launch handler
   * carrying an encounter context). Optional so non-encounter sessions
   * (swarm CLI runs, hot-seat quick games, raw `createGameSession`
   * callers) write nothing here. Read by the replay-library backfill
   * scan to recover the per-encounter fields when rebuilding the
   * manifest from disk.
   */
  readonly encounterMeta?: IEncounterMeta;
  /** Recorded Quick Game force BV, retained for Replay Library index rebuilds. */
  readonly quickMeta?: { readonly bvTotal: number };
  /**
   * Scenario objective markers
   * placed at generation time, keyed by canonical `"q,r"` hex key.
   * Carried on the seed event so `deriveState` can reconstruct the
   * objective map from the event log alone. Omitted for destruction-
   * only scenarios — an absent map behaves identically to today.
   */
  readonly objectives?: Record<string, IObjectiveMarker>;
  /** What the battle is fought over; absent when it is only the enemy force. */
  readonly mission?: IBattleMission;
  /**
   * Represented carryable ground objects present at scenario/session start.
   * Omitted for scenarios without object-carry state.
   */
  readonly groundObjects?: Record<string, IRepresentedGroundObjectState>;
  /**
   * Explicit represented minefield coordinate state present at scenario/session
   * start. Omitted for scenarios without authored minefield coordinates.
   */
  readonly minefields?: Readonly<Record<string, IRepresentedMinefieldState>>;
}

/**
 * Game started event payload.
 */
export interface IGameStartedPayload {
  /** Starting player (who moves first in first turn) */
  readonly firstSide: GameSide;
}

/**
 * Game ended event payload.
 */
export interface IGameEndedPayload {
  /** Winning side */
  readonly winner: GameSide | 'draw';
  /** Reason for game end */
  readonly reason:
    | 'destruction'
    | 'concede'
    | 'turn_limit'
    | 'objective'
    | 'aborted';
  /**
   * Final turn count when the game ended. Optional for back-compat with
   * NDJSON event streams written before this field was populated.
   */
  readonly turns?: number;
}

/**
 * Turn started event payload.
 * Empty object for events that don't carry additional data.
 */
export interface ITurnStartedPayload {
  /** Intentionally empty - turn number is in the event base */
  readonly _type?: 'turn_started';
  /** Vehicles whose crews picked off their iNarc pods as the turn ended. */
  readonly sweptINarcPods?: readonly string[];
}

/**
 * Turn ended event payload.
 * Empty object for events that don't carry additional data.
 */
export interface ITurnEndedPayload {
  /** Intentionally empty - turn number is in the event base */
  readonly _type?: 'turn_ended';
}

/**
 * Phase changed event payload.
 */
export interface IPhaseChangedPayload {
  /** Previous phase */
  readonly fromPhase: GamePhase;
  /** New phase */
  readonly toPhase: GamePhase;
  /** Vehicles whose crews picked off their iNarc pods as the turn ended. */
  readonly sweptINarcPods?: readonly string[];
  /**
   * Units that take no turn in the new phase for a reason only their side is
   * told. Whose turn it is stays known to all, so this is told without the why.
   */
  readonly sittingOut?: readonly string[];
}

/** One side's initiative in a free-for-all battle. */
export interface ISideInitiativeRoll {
  readonly side: GameSide;
  /** 2d6 results: the first roll, then one for every tie it was part of. */
  readonly rolls: readonly number[];
  /** Always recorded; not shown to the other sides when a match hides. */
  readonly modifier?: number;
}

/**
 * Initiative rolled event payload.
 */
export interface IInitiativeRolledPayload {
  /** Player roll result (2d6) */
  readonly playerRoll: number;
  /** Opponent roll result (2d6) */
  readonly opponentRoll: number;
  /** Player-side initiative modifier from source-backed force bonuses. */
  readonly playerModifier?: number;
  /** Opponent-side initiative modifier from source-backed force bonuses. */
  readonly opponentModifier?: number;
  /** Player roll plus modifier, when a modifier was applied. */
  readonly playerTotal?: number;
  /** Opponent roll plus modifier, when a modifier was applied. */
  readonly opponentTotal?: number;
  /**
   * Side whose Tactical Genius SPA replaced its initiative roll first.
   * `playerRoll` / `opponentRoll` remain the final raw 2d6 values.
   */
  readonly tacticalGeniusRerollSide?: GameSide;
  /** The other side, when it then replaced its own roll too. */
  readonly tacticalGeniusSecondRerollSide?: GameSide;
  /** Player raw 2d6 before the first Tactical Genius replacement, when used. */
  readonly playerOriginalRoll?: number;
  /** Opponent raw 2d6 before the first Tactical Genius replacement, when used. */
  readonly opponentOriginalRoll?: number;
  /** Winner of initiative */
  readonly winner: GameSide;
  /** Did the winner choose to move first? */
  readonly movesFirst: GameSide;
  /** Free-for-all battles only: every side's rolls, in seat order. */
  readonly sideRolls?: readonly ISideInitiativeRoll[];
  /**
   * Every individual d6 the server consumed to produce this event, in
   * consumption order (typically 4: player d6 + d6, opponent d6 + d6). OPTIONAL
   * so legacy single-player / hot-seat resolvers (which don't go through the
   * `RollCapture` wrapper) keep working without filling this in. The
   * multiplayer client renders dice straight from this array.
   */
  readonly rolls?: readonly number[];
}

/**
 * Explicit initiative order selected for the turn. `InitiativeRolled`
 * preserves dice/SPA audit details; this payload is the replayable turn-order
 * fact consumed by phase/activation state.
 */
export interface IInitiativeOrderSetPayload {
  /** Side that won the initiative roll. */
  readonly winner: GameSide;
  /** Side that acts first in alternating phases. */
  readonly firstMover: GameSide;
  /** Side that acts second in alternating phases. */
  readonly secondMover: GameSide;
  /** Free-for-all battles only: every side, first to act first. */
  readonly order?: readonly GameSide[];
}
