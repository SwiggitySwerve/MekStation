/**
 * AttackIntentComposer — shared prop + view types (change
 * `attack-phase-intent-composer`, phase 2, tactical-attack-intent
 * capability, design D5/D6/D7/D9/D10).
 *
 * The composer is the SOLE weapon-attack declaration surface while active
 * (Single Attack Authority): it hosts the Weapon Palette, the Heat & Effect
 * Ledger, the Twist Control, and the Volley Resolver, reading the
 * `attackIntent` store slice + the phase-1 derive layer. Every to-hit /
 * heat / penalty value it renders originates from existing calculators
 * (`projectComposerAssignments`, `deriveCombatWeaponRangeOptions`,
 * `packages/engine/src/constants/heat.ts`) — there is NO UI-local attack math in this
 * component tree.
 */

import type { WeaponFireMode } from '@/types/gameplay';
import type {
  AimedLocation,
  CalledShot,
} from '@/types/gameplay/CombatLocationTypes';

/**
 * The weapon's own listed facts, read from its `IWeaponStatus` (the same
 * fields the record sheet's weapon rows print), with the heat of the selected
 * fire mode and the range and damage of the loaded ammunition. A fact the
 * record does not carry is `null` and is not shown.
 */
export interface IListedWeaponStats {
  readonly heat: number | null;
  readonly damage: string | null;
  /** Short/medium/long brackets in hexes. */
  readonly ranges: {
    readonly short: number;
    readonly medium: number;
    readonly long: number;
  } | null;
  /** In place of the brackets for artillery: its range in map sheets. */
  readonly sheets?: string;
}

/**
 * One Weapon Palette row: the weapon's identity, its current assignment,
 * its forecast against the assigned target, and its toggle legality
 * against the FOCUSED working target (block-at-source with reasons).
 */
export interface IWeaponPaletteRow {
  readonly weaponId: string;
  readonly weaponName: string;
  readonly location: string;
  /** Target this weapon is currently assigned to (null = unassigned). */
  readonly assignedTargetId: string | null;
  readonly assignedTargetName: string | null;
  /** `true` when the assignment is against a non-primary target. */
  readonly isSecondaryAssignment: boolean;
  /** Inline secondary penalty (+1 front arc / +2 other), per D5/D6. */
  readonly secondaryPenalty: number | null;
  /** Final to-hit vs the ASSIGNED target (null when unassigned/blocked). */
  readonly finalToHit: number | null;
  /** 2d6 hit probability 0–100 vs the assigned target. */
  readonly hitProbability: number | null;
  /**
   * Ready-card reading: the forecast this unassigned weapon would carry if
   * assigned to the focused target (null when assigned, blocked, or the
   * projection has no value — never a fallback).
   */
  readonly preview: {
    readonly finalToHit: number;
    readonly hitProbability: number;
    readonly targetName: string;
  } | null;
  /** `true` when toggling against the focused target is illegal. */
  readonly toggleDisabled: boolean;
  /**
   * Rules-backed reason when blocked at source. Absent while no target is
   * focused: that is one palette-wide instruction, not a per-weapon error.
   */
  readonly toggleDisabledReason?: string;
  /** `true` when the toggle waits only for a focused working target. */
  readonly awaitingTarget: boolean;
  /**
   * Focused target the blocked toggle would have assigned to. Set only when
   * the toggle is blocked against a focused target; on an assigned row it
   * means the MOVE is blocked, not that the existing shot is invalid.
   */
  readonly blockedDestinationName?: string;
  /** Reason the existing assignment cannot fire. The player can still change it. */
  readonly assignmentBlockedReason?: string;
  /** Requested mode or the trajectory selected by the projection. */
  readonly mode: WeaponFireMode;
  /** The fire modes to choose from; empty when there is no choice. */
  readonly fireModes: readonly WeaponFireMode[];
  /** The location this assigned weapon aims at. */
  readonly aimedAt: string | null;
  /** Where this assigned weapon may aim; empty when it may not. */
  readonly aimOptions: IAimControl['options'];
  /** Where this assigned weapon's shot may be called; empty when it may not. */
  readonly callOptions: readonly CalledShot[];
  /** Listed heat, damage and ranges; null when the record carries none. */
  readonly listedStats: IListedWeaponStats | null;
}

/** Always-visible threshold chip (D10) for the Heat & Effect Ledger. */
export interface IThresholdChip {
  readonly id: 'shutdown' | 'ammo';
  readonly label: string;
  /** `safe` (below threshold), `risk` (roll required), `auto` (certain). */
  readonly state: 'safe' | 'risk' | 'auto';
  /** Rules output for a roll, zero below threshold and Infinity when automatic. */
  readonly targetNumber: number;
  /** Player-facing detail, e.g. "TN 6 to avoid" or "below heat 14". */
  readonly detail: string;
}

/** The "Aim At" choice against the focused target. */
export interface IAimControl {
  readonly targetId: string;
  readonly chosen: AimedLocation | null;
  readonly options: readonly {
    readonly location: AimedLocation;
    readonly label: string;
  }[];
}

/** One per-target group line in the Volley Resolver summary. */
export interface IResolverGroupLine {
  readonly targetId: string;
  readonly targetName: string;
  readonly isPrimary: boolean;
  readonly weaponCount: number;
}
