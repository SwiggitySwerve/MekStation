/**
 * Tactical Command type contract — UI adapter layer over engine actions.
 *
 * An `ITacticalCommand` is a single, dispatchable unit of UI intent that:
 *
 *   1. Names a category (movement, facing, weapon attack, physical
 *      attack, heat/end, utility, GM/referee). The action dock groups
 *      commands by category; context menus filter by it.
 *   2. Declares which phases it applies to (Movement, WeaponAttack,
 *      PhysicalAttack, Heat, End). Phase mismatches make the command
 *      ABSENT from the registry — phase guards are NOT a `disabledReason`.
 *   3. Exposes an `availability(state)` predicate that returns either
 *      `{ available: true }` or `{ available: false, reason: string }`.
 *      Disabled-with-reason commands stay visible so players learn
 *      why they cannot act (per the spec's "Disabled is informative"
 *      Decision).
 *   4. Optionally builds a `preview` object — path, facing, to-hit,
 *      heat, ammo, damage envelope, etc. — that the map / inspector
 *      surface can render BEFORE the player commits.
 *   5. Commits via `commit(state)`. Confirmation gating (`requiresConfirmation`)
 *      and undo flagging (`undoable`) live on the command itself so the
 *      dock and the context menu share the same lifecycle rules.
 *
 * All command surfaces (action dock, token context menu, hex context
 * menu) dispatch through the SAME registry. Per the spec's "Context
 * Menus Mirror Command Registry" requirement, no parallel dispatch
 * paths exist.
 *
 * Three-unit-reference decoupling rule:
 *   - `activeUnit`     — whose turn it is → drives command availability
 *   - `selectedUnit`   — map highlight cursor (NOT a command driver)
 *   - `inspectedUnit`  — right-tray record sheet (NOT a command driver)
 *
 * The MegaMek PR #5540 / #5573 firing-arc regression happened because
 * the upstream merged these three into one reference. Commands here
 * bind to `activeUnit` only.
 */

import type { CriticalSlotManifest } from '@/utils/gameplay/criticalHitResolution';
import type {
  IPhysicalAttackOption,
  PhysicalAttackInvalidReason,
  PhysicalOrderLimb,
  PhysicalAttackType,
} from '@/utils/gameplay/physicalAttacks/types';

import type { GroundMotionType } from '../unit/BaseUnitInterfaces';
import type { ICombatRangeHex } from './CombatProjectionInterfaces';
import type { IMovementRangeHex } from './GameplayUIInterfaces';
import type { IAttackInvalidPayload } from './GameSessionAttackEvents';
import type { GamePhase, LockState } from './GameSessionCoreTypes';
import type {
  IChargeChoice,
  OfferedUnitOrder,
} from './GameSessionMovementEvents';
import type { IComponentDamageState } from './GameSessionStateTypes';
import type {
  IHexCoordinate,
  IMovementCapability,
  MovementConversionMode,
} from './HexGridInterfaces';

/**
 * Top-level command categories. Determines dock grouping and which
 * context surfaces a command appears in:
 *
 *   - `movement`   — walk/run/jump/stand/etc. Shown in dock
 *                    during Movement; in token menu (own unit) +
 *                    hex menu (move-to-hex).
 *   - `facing`     — change facing without changing hex (e.g. torso
 *                    twist / chassis turn). Movement phase.
 *   - `weapon`     — fire a specific weapon or auto-volley. WeaponAttack
 *                    phase. Enemy token menu surfaces target-aware
 *                    weapon commands.
 *   - `physical`   — punch/kick/charge/DFA/club. PhysicalAttack phase.
 *                    Enemy token menu surfaces target-aware physical
 *                    commands.
 *   - `heat-end`   — phase advancement, end-of-turn cleanup, end-phase
 *                    commits. Phase end / Heat.
 *   - `utility`    — non-phase-specific abilities (search-and-rescue,
 *                    eject, declare retreat, request-spot). Always
 *                    visible when valid.
 *   - `gm`         — GM/referee-only commands (advance phase by force,
 *                    grant resource, set damage). Gated by GM mode in
 *                    a later wave; the registry already filters them
 *                    out for non-GM shellModes today.
 */
export type TacticalCommandCategory =
  | 'movement'
  | 'facing'
  | 'weapon'
  | 'physical'
  | 'heat-end'
  | 'utility'
  | 'gm';

/**
 * Result returned by `command.availability(state)`. When `available`
 * is false, `reason` MUST be a player-facing string (no internal
 * codes) — surfaced in tooltips and the detail pane per the spec's
 * `Disabled command explains invalidity` scenario.
 */
export type CommandAvailability =
  | { readonly available: true }
  | { readonly available: false; readonly reason: string };

/** The order to set off one of several demolition charges. */
export interface IChargeOrder {
  readonly charge: IChargeChoice;
  readonly label: string;
  readonly detail: string;
}

export interface IEquipmentOrder {
  /** The PPC whose capacitor is ordered; absent for the Blue Shield. */
  readonly weaponId?: string;
  readonly on: boolean;
  readonly label: string;
  readonly detail: string;
  /** Asks in fewer words than the label, which names the location too. */
  readonly question?: IOrderQuestion;
}

/** The heading and the button of an order's confirmation step. */
export interface IOrderQuestion {
  readonly title: string;
  readonly confirm: string;
  /** Nothing is lost by it, so its button does not warn. */
  readonly harmless?: boolean;
}

/**
 * Selection context passed into command availability/preview/commit.
 *
 * This is intentionally a NARROW projection of the selection
 * plus engine-derived facts the registry needs. The command adapter
 * functions do NOT pull from the store directly — that would defeat
 * unit-testability and make availability predicates non-pure.
 */
export interface IWeaponJamOrder {
  readonly weaponId: string;
  readonly name: string;
}

export interface ITacticalCommandContext {
  /**
   * Unit id whose turn it is. Commands bind here, NOT to selectedUnit.
   * `null` when no active unit (between turns, post-game).
   */
  readonly activeUnitId: string | null;
  /**
   * True while the Movement Intent Composer is the active movement surface
   * (tactical-movement-intent 'Single Movement Authority'). Movement builders
   * drop the posture/traversal verbs from the dock so the composer's palette
   * is their ONLY home; equipment/state commands (MASC, Supercharger,
   * Cancel) stay dock-side. The composer palette itself imports
   * the command arrays directly, so its legality predicates are unaffected.
   */
  readonly movementComposerActive?: boolean;
  /**
   * True while the Attack Intent Composer is the active weapon-attack
   * surface. Weapon builders drop the fire/clear verbs from the dock (the
   * composer's Volley Resolver is their only home) and the declare
   * command routes into composer state (target focus) instead of the
   * legacy attack plan.
   */
  readonly attackComposerActive?: boolean;
  /** The active unit is a vehicle that may clear its jammed turret now. */
  readonly activeUnitCanClearTurretJam?: boolean;
  /** The jammed guns the active unit may clear now. */
  readonly activeUnitWeaponJams?: readonly IWeaponJamOrder[];
  /** Set when the active unit may switch its stealth armor: what it would order. */
  readonly activeUnitStealthArmorOrder?: 'on' | 'off';
  /** The capacitor and Blue Shield orders the active unit may give. */
  readonly activeUnitEquipmentOrders?: readonly IEquipmentOrder[];
  /** The active unit's pilot has no way to eject. */
  readonly activeUnitCannotEject?: boolean;
  /** Why the active unit may not spot its target now. */
  readonly activeUnitSpotRefusal?: string;
  /** The unit could spot; it is the chosen enemy it may not spot. */
  readonly activeUnitSpotTargetRefused?: boolean;
  /** The orders for its own systems that the active unit may give. */
  readonly activeUnitOrders?: readonly OfferedUnitOrder[];
  /** The charges the active unit may set off one by one. */
  readonly activeUnitCharges?: readonly IChargeOrder[];
  /** How many may set off their suicide implants, and what each number does. */
  readonly activeUnitDetonation?: ICommandAmount;
  /** Clearing a jam leaves this unit its attacks (Core house rule). */
  readonly activeUnitAttacksWhileClearing?: true;
  /** Map cursor selection — used only by preview, never by availability. */
  readonly selectedUnitId: string | null;
  /** Target the player is aiming at (attack commands). */
  readonly targetUnitId: string | null;
  /** The enemy under consideration while the volley is still being composed. */
  readonly focusedTargetUnitId?: string | null;
  /**
   * Shared combat projection for targetUnitId, when the map has already
   * derived one. Weapon commands use this to reject blocked volleys before
   * commit with the same rules-backed reason shown on the map.
   */
  readonly targetCombatProjection?: ICombatRangeHex | null;
  /**
   * Target-id keyed combat projections. Context menus can override
   * targetUnitId and pick the matching projection without recalculating
   * range, arc, LOS, visibility, or weapon availability in the menu layer.
   */
  readonly combatProjectionByTargetId?: Readonly<
    Record<string, ICombatRangeHex>
  >;
  /**
   * Shared movement projection for hoveredHex, when the map has already
   * derived one. Movement commands use this to reject blocked destinations
   * before commit with the same rules-backed reason shown on the map.
   */
  readonly targetMovementProjection?: IMovementRangeHex | null;
  /**
   * Hex-keyed movement projections. Hex context menus can override
   * hoveredHex and pick the matching projection without recalculating
   * terrain, elevation, MP, heat, or illegal-destination reasons.
   */
  readonly movementProjectionByHex?: Readonly<
    Record<string, IMovementRangeHex>
  >;
  /**
   * Shared physical-attack projection for the currently planned target row.
   * Physical commands use this to reject blocked punch/kick/charge/DFA/club
   * commits before dispatch with the same rules-backed reason shown in the
   * physical preview surface.
   */
  readonly targetPhysicalAttackOption?: IPhysicalAttackOption | null;
  /**
   * Physical attack options for the current target. Token context menus use
   * this to gate each physical command against the right-clicked target without
   * recalculating physical restrictions in the menu layer.
   */
  readonly targetPhysicalAttackOptions?:
    | readonly IPhysicalAttackOption[]
    | null;
  /**
   * Target-id keyed physical attack options. Enemy token context menus can
   * override targetUnitId and pick the matching projection rows from this map.
   */
  readonly physicalAttackOptionsByTargetId?: Readonly<
    Record<string, readonly IPhysicalAttackOption[]>
  >;
  /** Hex the cursor is hovering, if any. */
  readonly hoveredHex: IHexCoordinate | null;
  /** Current game phase. Drives phase-filter at the registry level. */
  readonly phase: GamePhase;
  /** True if the local viewer can act (their turn + connected, etc). */
  readonly canAct: boolean;
  /** True when the active unit is currently prone and can attempt to stand. */
  readonly activeUnitProne?: boolean;
  /** True when the active unit is currently hull-down and can exit that posture. */
  readonly activeUnitHullDown?: boolean;
  /** Current movement declaration lock state for the active unit. */
  readonly activeUnitLockState?: LockState;
  /** Current heat on the active unit, used for heat-reduced movement MP gates. */
  readonly activeUnitHeat?: number;
  /** MP used before a fall the active unit is moving on from. */
  readonly activeUnitMpSpentBeforeFall?: number;
  /** True when the active unit already has a movement preview/plan queued. */
  readonly activeUnitHasPlannedMovement?: boolean;
  /**
   * Whether the active unit mounts MASC / a Supercharger. `false` drops the
   * matching activation command from the dock entirely — a unit that mounts
   * neither must not surface the affordance (re-audit DC-03; the engine
   * would refuse anyway, but a dead button is a broken promise). `undefined`
   * (legacy contexts) preserves the old always-render behavior.
   */
  readonly activeUnitHasMASC?: boolean;
  readonly activeUnitHasSupercharger?: boolean;
  /**
   * Vibro-claw count on the active BA squad (0 when the squad mounts none
   * or the active unit is not a BA squad). Equipment-reality gate for the
   * vibro-claw physical command: the UI MUST hide the vibroclaw action
   * button when the squad's vibroClaws === 0.
   */
  readonly activeUnitVibroClawCount?: number;
  /** Runtime conversion mode for LAM / QuadVee style movement controls. */
  readonly activeUnitConversionMode?: MovementConversionMode | number;
  /** Represented vehicle motive used by VTOL/WiGE altitude controls. */
  readonly activeUnitVehicleMotionType?: GroundMotionType;
  /** Represented VTOL/WiGE vehicle altitude, where 0 means landed/hovering. */
  readonly activeUnitVehicleAltitude?: number;
  /** A squad or platoon that may land: 0 landed, 1 flying. */
  readonly activeUnitInfantryAltitude?: number;
  /** MP its altitude orders and a change of mode have cost this turn. */
  readonly activeUnitAltitudeMpSpent?: number;
  /** Too many units stand on the ground of the hex it is above. */
  readonly activeUnitLandingHexFull?: boolean;
  /** True when the active ProtoMek combat state is a represented Glider chassis. */
  readonly activeUnitProtoGlider?: boolean;
  /** Represented ProtoMek Glider altitude, where 0 means grounded. */
  readonly activeUnitProtoAltitude?: number;
  /** Represented LAM AirMek WiGE elevation selected through altitude controls. */
  readonly activeUnitLamAirMekAltitude?: number;
  /** Active unit terrain tag at its current hex, used by source-backed action gates. */
  readonly activeUnitTerrain?: string;
  /** Active unit elevation at its current hex, when represented by the map. */
  readonly activeUnitElevation?: number;
  /** Source-backed reason the active unit cannot complete a stand-up attempt. */
  readonly activeUnitStandUpImpossibleReason?: string;
  /** Active unit component damage used by posture commands with damage-scaled costs. */
  readonly activeUnitComponentDamage?: IComponentDamageState;
  /** The active unit's critical slots, for what a QuadVee pays to convert. */
  readonly activeUnitCriticalSlots?: CriticalSlotManifest;
  /** Active unit gyro type used by damage-sensitive runtime movement gates. */
  readonly activeUnitGyroType?: string;
  /** Active unit destroyed locations used by posture commands with limb gates. */
  /** With the legs that count as lost (`lostLocations`). */
  readonly activeUnitDestroyedLocations?: readonly string[];
  /** Active session optional-rule keys used by source-backed command gates. */
  readonly optionalRules?: readonly string[];
  /**
   * Engine-derived movement envelope for activeUnitId, when available.
   * Command availability uses this to explain unavailable movement modes
   * before a player selects a map destination.
   */
  readonly movementCapability?: IMovementCapability | null;
}

/**
 * Movement preview payload — emitted by movement command adapters.
 * Used by `useCommandPreview` to drive path/facing overlays already
 * wired into HexMapDisplay.
 */
export interface IMovementCommandPreview {
  readonly kind: 'movement';
  /** Path hexes from origin to destination (inclusive of both ends). */
  readonly path: readonly IHexCoordinate[];
  /** Movement-point cost of the previewed path. */
  readonly mpCost: number;
  /** Proposed final facing after movement (0..5). */
  readonly finalFacing: number;
  /** Walk vs run vs jump (drives heat preview + indicator color). */
  readonly mode: 'walk' | 'run' | 'jump';
  /** Rules-level movement mode used for terrain/elevation pathing. */
  readonly movementMode?: string;
  /** Terrain modifier paid on the final step into the destination hex. */
  readonly terrainCost?: number;
  /** MP charged for facing changes along the previewed path. */
  readonly turningCost?: number;
  /** Elevation delta from the previous path hex into the destination hex. */
  readonly elevationDelta?: number;
  /** Elevation MP paid on the final step into the destination hex. */
  readonly elevationCost?: number;
  /** Heat generated if the previewed movement is committed. */
  readonly heatGenerated?: number;
  /** Player-facing reason the previewed destination is blocked. */
  readonly blockedReason?: string;
  /** True if the previewed destination is unreachable (over MP). */
  readonly unreachable: boolean;
}

/**
 * Weapon attack preview payload — populated when an enemy is selected
 * during WeaponAttack phase.
 */
export interface IWeaponAttackCommandPreview {
  readonly kind: 'weapon-attack';
  readonly targetUnitId: string;
  /** True when the rules projection says this attack can be committed. */
  readonly attackable: boolean;
  /** To-hit number after all modifiers (2..12). */
  readonly toHit: number | null;
  /** Range band the target falls into. */
  readonly rangeBand: 'short' | 'medium' | 'long' | 'extreme' | 'out';
  /** Engine-aligned attack rejection reason for blocked previews. */
  readonly attackInvalidReason?: IAttackInvalidPayload['reason'];
  /** Engine-style detail string paired with attackInvalidReason. */
  readonly attackInvalidDetails?: string;
  /** Player-facing reason the attack cannot be committed. */
  readonly blockedReason?: string;
  /** Total heat the attack will generate. */
  readonly heatCost: number;
  /** Weapon ids included in the projected attack volley. */
  readonly weaponIds: readonly string[];
  /** Player-facing weapon names included in the projected attack volley. */
  readonly weaponNames: readonly string[];
  /** Ammo type -> number of shots consumed. */
  readonly ammoUsage: Readonly<Record<string, number>>;
  /** Per-weapon expected damage (sum across selected weapons). */
  readonly expectedDamage: number;
}

/**
 * Physical attack preview payload — populated when an enemy is selected
 * during PhysicalAttack phase.
 */
export interface IPhysicalAttackCommandPreview {
  readonly kind: 'physical-attack';
  readonly targetUnitId: string;
  readonly attackType: PhysicalAttackType;
  /** Selected limb for punch/kick rows and limb-specific restrictions. */
  readonly limb?: PhysicalOrderLimb | null;
  /** True when the physical-attack projection says this row can commit. */
  readonly attackable: boolean;
  readonly toHit: number | null;
  readonly damage: number;
  /** Self-damage from the attack (e.g. DFA, charge). */
  readonly selfDamage: number;
  /** Whether a piloting skill roll is required. */
  readonly requiresPSR: boolean;
  /** Miss consequence surfaced before commit. */
  readonly onMiss?: 'AttackerFalls' | 'None' | null;
  /** Engine-side physical restriction codes blocking this attack. */
  readonly restrictionReasonCodes?: readonly PhysicalAttackInvalidReason[];
  /** Player-facing restriction text derived from the physical projection. */
  readonly blockedReasons?: readonly string[];
}

/** Discriminated union of all preview kinds. */
export type ICommandPreview =
  | IMovementCommandPreview
  | IWeaponAttackCommandPreview
  | IPhysicalAttackCommandPreview;

/**
 * Side-effect contract returned by `command.commit(state)`. Command
 * surfaces dispatch the underlying `actionId` through the existing
 * `onAction(actionId, payload?)` channel.
 */
export interface ICommandCommitResult {
  /** Action id forwarded to `onAction` for the existing engine plumbing. */
  readonly actionId: string;
  /** Optional structured payload for downstream engine handlers. */
  readonly payload?: Readonly<Record<string, unknown>>;
}

/** A number the player picks as they confirm a command, from 1 to `max`. */
export interface ICommandAmount {
  readonly label: string;
  readonly max: number;
  /** What the command does with this number. */
  readonly detail: (amount: number) => string;
}

/** Structured command payload forwarded alongside legacy action ids. */
export type TacticalActionPayload = ICommandCommitResult['payload'];

/** Dispatch callback shared by the dock, context menus, and host layout. */
export type TacticalActionHandler = (
  actionId: string,
  payload?: TacticalActionPayload,
) => void;

/**
 * The core command shape — the UI adapter over an engine action.
 *
 * Adapter authors should keep `availability` PURE: same input ->
 * same output, no store reads, no engine mutation. The registry calls
 * it on every relevant render to keep dock tooltips fresh.
 */
export interface ITacticalCommand {
  /** Stable id (e.g. "movement.walk", "weapon.fire-volley"). */
  readonly id: string;
  /** Category for dock grouping + context-menu filtering. */
  readonly category: TacticalCommandCategory;
  /** Player-facing label ("Walk", "Fire Volley", "End Phase"). */
  readonly label: string;
  /** What a player should know before giving the order, shown under it. */
  readonly note?: string;
  /** Optional icon identifier (matches icon registry; today: opaque string). */
  readonly icon?: string;
  /** Optional hotkey hint shown in tooltip ("Space", "Ctrl+M"). */
  readonly hotkey?: string;
  /**
   * Phases in which the command MAY appear. Outside these phases the
   * registry filters it out entirely (no disabled-with-reason).
   */
  readonly phaseConstraints: readonly GamePhase[];
  /**
   * Pure availability check. Returns either available:true or
   * available:false + reason string for disabled-with-reason rendering.
   */
  availability(ctx: ITacticalCommandContext): CommandAvailability;
  /**
   * Optional preview builder. Returns the preview payload for the
   * given context, or `null` when no preview applies (e.g. End Phase
   * has no preview). Pure with respect to context.
   */
  preview?(ctx: ITacticalCommandContext): ICommandPreview | null;
  /**
   * Compute the engine-dispatch payload at commit time. Pure — does
   * NOT touch the store directly. The dock takes the returned
   * `actionId` and optional `payload` and routes them through `onAction`.
   */
  commit(ctx: ITacticalCommandContext, amount?: number): ICommandCommitResult;
  /**
   * True if the command must show an explicit confirm step before
   * `commit` fires. Used for irreversible actions (charge, DFA,
   * end phase with unresolved attacks).
   */
  readonly requiresConfirmation: boolean;
  /**
   * Optional sentence the confirmation step shows, stating what approving
   * the command commits (for example, that it ends the unit's movement).
   */
  readonly confirmationDetail?: string;
  /** The heading and the button of that step, where the label is too long. */
  readonly confirmationWords?: IOrderQuestion;
  /** Asks for a number in the confirmation step, and says what each one does. */
  readonly confirmationAmount?: ICommandAmount;
  /** True if the command can be undone after commit. */
  readonly undoable: boolean;
  /**
   * True if the command targets an enemy unit. Drives token context
   * menu inclusion when the player right-clicks an enemy token.
   */
  readonly targetsEnemy?: boolean;
  /**
   * True if the command targets a hex (not a unit). Drives hex
   * context menu inclusion.
   */
  readonly targetsHex?: boolean;
}

/**
 * Tooltip / detail-pane content derived from a command's availability
 * + hotkey + label. Pure helper for `CommandTooltip` so the same
 * formatting rules apply to dock and menu surfaces.
 */
export interface ICommandTooltip {
  readonly label: string;
  readonly hotkey?: string;
  readonly disabledReason?: string;
}

/**
 * Pure tooltip builder — combines label, hotkey, and (if any)
 * availability reason. Centralised so the dock, the token menu, and
 * the hex menu render identical tooltip surfaces for the same command.
 */
export function buildCommandTooltip(
  command: ITacticalCommand,
  availability: CommandAvailability,
): ICommandTooltip {
  return {
    label: command.label,
    hotkey: command.hotkey,
    disabledReason: availability.available ? undefined : availability.reason,
  };
}

/**
 * Filter a list of commands by current phase. Used at registry
 * construction time so the dock and context menus see the same
 * pre-filtered set.
 */
export function filterCommandsByPhase(
  commands: readonly ITacticalCommand[],
  phase: GamePhase,
): readonly ITacticalCommand[] {
  return commands.filter((c) => c.phaseConstraints.includes(phase));
}
