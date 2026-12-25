/**
 * Pilot Interfaces
 * Core type definitions for the pilot system.
 */

import type { IPilotAward } from '../award/AwardInterfaces';
import type { IEntity } from '../core/IEntity';
import type { BattleResult } from '../gameplay/BattleResult';
import type { ISPADesignation } from './SPADesignation';

// =============================================================================
// Enums
// =============================================================================

/**
 * Pilot type determines persistence and tracking behavior.
 */
export enum PilotType {
  /** Full database storage with career tracking */
  Persistent = 'persistent',
  /** Inline definition, no storage - for quick NPCs */
  Statblock = 'statblock',
}

/**
 * Pilot status for campaign tracking.
 */
export enum PilotStatus {
  Active = 'active',
  Injured = 'injured',
  MIA = 'mia',
  KIA = 'kia',
  Retired = 'retired',
}

/**
 * Experience level templates for quick pilot generation.
 *
 * Pilot experience level for skills and salary calculations.
 * @see SkillExperienceLevel for character progression in campaign skills
 * @see MarketExperienceLevel for personnel market hiring
 */
export enum PilotExperienceLevel {
  Green = 'green',
  Regular = 'regular',
  Veteran = 'veteran',
  Elite = 'elite',
}

// =============================================================================
// Core Interfaces
// =============================================================================

/**
 * Pilot combat skills.
 * Lower values are better (BattleTech convention).
 */
export interface IPilotSkills {
  /** Gunnery skill (1-8, lower is better). Default: 4 */
  readonly gunnery: number;
  /** Piloting skill (1-8, lower is better). Default: 5 */
  readonly piloting: number;
}

/**
 * Kill record for tracking pilot achievements.
 */
export interface IKillRecord {
  /** ID of the killed unit */
  readonly targetId: string;
  /** Name of the killed unit */
  readonly targetName: string;
  /** Weapon used for the kill */
  readonly weaponUsed: string;
  /** Date of the kill */
  readonly date: string;
  /** Game session ID where kill occurred */
  readonly gameId: string;
}

/**
 * Mission record for tracking pilot history.
 */
export interface IMissionRecord {
  /** Mission/game session ID */
  readonly gameId: string;
  /** Mission name or description */
  readonly missionName: string;
  /** Date of the mission */
  readonly date: string;
  /** Outcome of the mission */
  readonly outcome: BattleResult;
  /** XP earned in this mission */
  readonly xpEarned: number;
  /** Kills in this mission */
  readonly kills: number;
}

/**
 * What one applied campaign battle did for a vault pilot. Written once per
 * matchId when the outcome is applied (`postBattleProcessor`); never edited.
 */
export interface IPilotBattleRecord {
  readonly matchId: string;
  readonly campaignId: string;
  readonly contractId: string | null;
  readonly scenarioId: string | null;
  /** The campaign date the outcome was applied on (ISO), never wall clock. */
  readonly appliedOn: string;
  readonly kills: number;
  readonly damageDealt: number;
  readonly damageReceived: number;
  /** The pilot was not killed. */
  readonly survived: boolean;
  readonly result: BattleResult;
  /** The pilot ejected. Absent when not, and on older records. */
  readonly ejected?: true;
  /** Won with at least twice as many enemy units as friendly ones. */
  readonly wonOutnumbered?: true;
  /** Won as the only unit of a team of two or more still standing. */
  readonly soleSurvivorWin?: true;
}

/**
 * Pilot career totals and progression. A list of pilots carries no more than
 * this; the detailed records are in `IPilotCareerHistory`.
 */
export interface IPilotCareer {
  /** Total missions completed */
  readonly missionsCompleted: number;
  /** Total victories */
  readonly victories: number;
  /** Total defeats */
  readonly defeats: number;
  /** Total draws */
  readonly draws: number;
  /** Total kills across all missions */
  readonly totalKills: number;
  /** Current XP pool (available for spending) */
  readonly xp: number;
  /** Total XP ever earned */
  readonly totalXpEarned: number;
  /** Pilot rank/title */
  readonly rank: string;
}

/** A career with its detailed records, newest first. */
export interface IPilotCareerHistory extends IPilotCareer {
  /** Detailed kill records */
  readonly killRecords: readonly IKillRecord[];
  /** Mission history */
  readonly missionHistory: readonly IMissionRecord[];
}

/**
 * Designation payload stored alongside an SPA. Wave 2b replaced the
 * original `{ kind: string; value: string }` stub with the typed
 * discriminated union exported from `./SPADesignation`. We keep
 * `IPilotAbilityDesignation` as a re-export alias so code paths that
 * still spell the old name (Wave 2a wiring, the SQLite repository, the
 * picker prop type) continue to compile after the swap.
 */
export type IPilotAbilityDesignation = ISPADesignation;

/**
 * Reference to an ability owned by a pilot.
 */
export interface IPilotAbilityRef {
  /** Ability ID */
  readonly abilityId: string;
  /** Date acquired */
  readonly acquiredDate: string;
  /** Game session where acquired (if applicable) */
  readonly acquiredGameId?: string;
  /** Designation chosen at purchase (Weapon Specialist target, Range Master
   *  bracket, etc). Optional — present only for SPAs that require one. */
  readonly designation?: IPilotAbilityDesignation;
  /** XP cost paid at acquisition. Used to refund the exact amount when an
   *  ability is removed during the creation flow. Nullable for legacy rows
   *  inserted before Phase 5 Wave 2a. */
  readonly xpSpent?: number;
}

/**
 * Pilot identity information.
 */
export interface IPilotIdentity {
  /** Display name */
  readonly name: string;
  /** Callsign/nickname (optional) */
  readonly callsign?: string;
  /** Faction/house affiliation (optional) */
  readonly affiliation?: string;
  /** Portrait image URL or identifier (optional) */
  readonly portrait?: string;
  /** Background notes/biography (optional) */
  readonly background?: string;
  /** Date of birth, used by aging mechanics. Optional — NPCs without DOB skip aging. */
  readonly birthDate?: string | Date;
}

/**
 * Complete pilot entity.
 */
export interface IPilot extends IEntity, IPilotIdentity {
  /** Pilot type (persistent or statblock) */
  readonly type: PilotType;
  /** Current status */
  readonly status: PilotStatus;
  /** Combat skills */
  readonly skills: IPilotSkills;
  /**
   * Explicit RPG Toughness numeric crew value for consciousness checks.
   * Legacy ability aliases named "toughness" do not imply this value.
   */
  readonly rpgToughness?: number;
  /** Current wounds (0-6, 6 = death) */
  readonly wounds: number;
  /** Career totals (only for persistent pilots) */
  readonly career?: IPilotCareer;
  /** Special abilities owned */
  readonly abilities: readonly IPilotAbilityRef[];
  /** Awards earned by this pilot */
  readonly awards?: readonly IPilotAward[];
  /**
   * One record per campaign battle applied to this pilot, keyed by matchId.
   * The pilot's career stats derive from these (`derivePilotStats`).
   */
  readonly battleRecords?: readonly IPilotBattleRecord[];
  /** Creation timestamp */
  readonly createdAt: string;
  /** Last update timestamp */
  readonly updatedAt: string;
}

/** A pilot read on their own, with the detailed records a list leaves out. */
export interface IPilotWithHistory extends IPilot {
  readonly career?: IPilotCareerHistory;
}

// =============================================================================
// Creation Types
// =============================================================================

/**
 * Options for creating a new pilot.
 */
export interface ICreatePilotOptions {
  /** Pilot identity */
  readonly identity: IPilotIdentity;
  /** Pilot type */
  readonly type: PilotType;
  /** Initial skills */
  readonly skills: IPilotSkills;
  /** Initial abilities (by ID) */
  readonly abilityIds?: readonly string[];
  /** Starting XP (for persistent pilots) */
  readonly startingXp?: number;
  /** Initial rank */
  readonly rank?: string;
}

/**
 * Template for quick pilot generation.
 */
export interface IPilotTemplate {
  /** Template level */
  readonly level: PilotExperienceLevel;
  /** Display name */
  readonly name: string;
  /** Default skills for this level */
  readonly skills: IPilotSkills;
  /** Starting XP budget */
  readonly startingXp: number;
  /** Description */
  readonly description: string;
}

// =============================================================================
// Statblock Type (Inline Pilot Definition)
// =============================================================================

/**
 * Minimal pilot definition for quick NPC creation.
 * Not persisted to database.
 */
export interface IPilotStatblock {
  /** Display name */
  readonly name: string;
  /** Gunnery skill */
  readonly gunnery: number;
  /** Piloting skill */
  readonly piloting: number;
  /** Optional abilities (by ID) */
  readonly abilityIds?: readonly string[];
}
