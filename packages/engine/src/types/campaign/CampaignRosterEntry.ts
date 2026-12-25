/**
 * Campaign Roster Entry
 *
 * The single per-campaign roster entry type that holds the employment
 * relationship between a vault `IPilot` (or inline NPC statblock) and a
 * specific campaign.
 */

import type { IPilotStatblock } from '@/types/pilot/PilotInterfaces';

import type { CampaignPilotStatus } from './CampaignPilotStatus';
import type { CampaignPersonnelRole } from './enums/CampaignPersonnelRole';
import type { MarketExperienceLevel } from './markets/marketTypes';
import type { Money } from './Money';
import type { IInjury } from './Person';
import type { IPersonTraits } from './progression/progressionTypes';

// =============================================================================
// Roster Entry Interface
// =============================================================================

/**
 * Per-campaign roster entry. Holds employment relationship + campaign-scoped
 * state, statistics, assignment, and training. Identity (skills/XP/abilities)
 * is resolved via `pilotId` join to vault `IPilot` (PC case) or via inline
 * `statblockData` (NPC case).
 *
 * **Discriminator (soft):** PC entries set `pilotId` to a vault
 * `IPilot.id`; NPC entries set both `pilotId` (a roster-local identifier)
 * AND `statblockData` (the source of truth for NPC identity). The types do
 * not enforce it.
 */
export interface ICampaignRosterEntry {
  // ===========================================================================
  // Identity reference
  // ===========================================================================

  /**
   * Reference to vault pilot ID (PC case) or roster-local identifier (NPC case).
   * Always present. For NPC entries, the authoritative identity lives on
   * `statblockData` — `pilotId` is a stable handle for persistence + assignment.
   */
  readonly pilotId: string;

  /**
   * Display name (cached for list views without a vault join).
   * Source of truth: vault `IPilot.name` (PC) or `statblockData.name` (NPC).
   */
  readonly pilotName: string;

  /**
   * Inline frozen statblock for NPC entries. Undefined for PC entries
   * (whose identity lives on vault `IPilot`).
   */
  readonly statblockData?: IPilotStatblock;

  // ===========================================================================
  // Current campaign state
  // ===========================================================================

  /** Current operational status (campaign-scoped) */
  readonly status: CampaignPilotStatus;

  /** Current wounds (0-6 for MechWarriors) */
  readonly wounds: number;

  /** Recovery time remaining in mission cycles */
  readonly recoveryTime: number;

  // ===========================================================================
  // Campaign-scoped statistics
  //
  // These fields are scoped to THIS campaign. Lifetime aggregates live on
  // vault `IPilot.career.*` for PC entries.
  // ===========================================================================

  /** Current XP pool available for spending */
  readonly xp: number;

  /** XP earned in THIS campaign (vault stores total XP across all campaigns) */
  readonly campaignXpEarned: number;

  /** Kills this campaign */
  readonly campaignKills: number;

  /** Missions completed this campaign */
  readonly campaignMissions: number;

  // ===========================================================================
  // Assignment
  // ===========================================================================

  /**
   * Currently assigned unit ID, mirroring that roster unit's `pilotId`.
   * `lib/campaign/personnel/pilotSeats.ts` changes both sides together.
   */
  readonly assignedUnitId?: string;

  /** Canonical unit-dataset key for the assigned unit, when known. */
  readonly unitRef?: string;

  // ===========================================================================
  // Employment
  // ===========================================================================

  /**
   * Date this character was hired into THIS campaign.
   * Required: every roster entry
   * must declare a hire date at construction time so downstream helpers
   * (turnover modifiers, salary tenure bonuses, audit feeds) can rely on
   * its presence without fallback chains.
   */
  readonly hireDate: Date;

  /**
   * Campaign-specific salary override. `null`/undefined = use the
   * vault/role default from `BASE_MONTHLY_SALARY`.
   */
  readonly salary?: Money;

  /**
   * Reason for departure (normally accompanies Retired or Deserted status).
   * Any non-null reason also marks legacy roster entries as departed.
   * Used by the turnover processor for narrative + ledger entries.
   */
  readonly departureReason?: string;

  /**
   * Active injuries for advanced medical tracking.
   *
   * Defaults to `[]` (no injuries) when unset.
   */
  readonly injuries?: readonly IInjury[];

  /**
   * ATOW Body score, 1 to 10, which Alternate Medical rolls on. Absent means
   * MekHQ's default of 5 (`Attributes.java:94`).
   */
  readonly body?: number;

  /**
   * Standard medical-system Medicine skill target number. Lower is better,
   * matching BattleTech skill checks. Optional entries fall back to the
   * existing default target.
   */
  readonly medicineSkill?: number;

  // ===========================================================================
  // Personnel role + rank
  // ===========================================================================

  /**
   * Primary role in the unit. Required — every entry must declare its role
   * so downstream helpers (doctorCapacity, salaryService) can filter and
   * categorize without synthesizing defaults.
   *
   * Backward compat: `useCampaignRosterStore` persist migration defaults
   * existing entries without this field to `CampaignPersonnelRole.PILOT`.
   */
  readonly primaryRole: CampaignPersonnelRole;

  /**
   * Numeric rank index (0-based position in the rank table).
   * Required — every entry must declare a rank index; `rankService.rankChange`
   * compares it with the new one to tell a promotion from a demotion.
   *
   * Backward compat: `useCampaignRosterStore` persist migration defaults
   * existing entries without this field to `0`.
   */
  readonly rankIndex: number;

  /**
   * Trait flags that modify skill costs and aging/progression mechanics.
   *
   * Optional. `aging.ts` and `vocationalTrainingProcessor.ts` read AND write
   * `traits.glassJaw`, `traits.slowLearner`, `traits.vocationalXPTimer`.
   */
  readonly traits?: IPersonTraits;

  /**
   * Date of last promotion. Optional. Read by the turnover modifier for a
   * recent promotion.
   */
  readonly lastPromotionDate?: Date;

  // ===========================================================================
  // Unit flags
  // ===========================================================================

  /**
   * Whether this person is a founder of the unit (entitles +1 share).
   * Nothing sets it yet.
   * Additive optional — no migration risk; existing entries without it
   * are treated as non-founders.
   */
  readonly isFounder?: boolean;

  /**
   * Whether this person is the unit commander.
   * Additive optional — existing entries without it treated as non-commander.
   */
  readonly isCommander?: boolean;

  // ===========================================================================
  // The person: skills of support staff, care, age, second job
  // ===========================================================================

  /**
   * How experienced someone was when hired. Support staff take their skills
   * from it (`supportSkills.ts`); absent on people from older saves.
   */
  readonly experienceLevel?: MarketExperienceLevel;

  /** The doctor the player chose for this patient; absent means automatic. */
  readonly assignedDoctorId?: string;

  /** Day of birth as `YYYY-MM-DD`; absent until the campaign has given one. */
  readonly birthDate?: string;

  /** The last birthday whose effects were applied, as an age in years. */
  readonly agedTo?: number;

  /** A second job, paid at half that job's base salary. */
  readonly secondaryRole?: CampaignPersonnelRole;

  /** Crew trades learned here, which can be chosen as the second job. */
  readonly trades?: readonly CampaignPersonnelRole[];

  /** Finished jobs since the last experience earned for them. */
  readonly tasksTowardXp?: number;

  /** Points of battle fatigue (`fatigue/fatigue.ts`); absent means none. */
  readonly fatigue?: number;

  /** Became tired and has not yet recovered to 0; the recovery is reported. */
  readonly recoveringFromFatigue?: boolean;

  /** A Clan warrior taken as a bondsman, who draws no pay and never leaves. */
  readonly isBondsman?: boolean;

  /** Loyalty score, 3 to 18; higher is more loyal. */
  readonly loyalty?: number;

  /** Ability ids of the implants this campaign bought for this person. */
  readonly implants?: readonly string[];

  /**
   * Experience rank (Green 1 to Elite 4) the day step last saw, kept while
   * veterans gain abilities, to notice who becomes one.
   */
  readonly experienceSeen?: number;

  /** Ability id this person gained by becoming a veteran in this campaign. */
  readonly veteranAbility?: string;

  /** Faction a recruit came from; absent means the campaign's own. */
  readonly originFaction?: string;

  /** Abilities a doctor bought here, by id (`medical/doctorAbilities.ts`). */
  readonly doctorAbilities?: readonly string[];

  /** Edge points a doctor bought here. */
  readonly edge?: number;

  /** Edge points used, which come back after `until`, a Monday. */
  readonly edgeSpent?: { readonly points: number; readonly until: string };

  /** Leadership skill level bought here, 1 to 10; absent means none. */
  readonly leadership?: number;
}
