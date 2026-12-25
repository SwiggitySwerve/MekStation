/**
 * Random Pilot Generator
 *
 * Generates N brand-new statblock pilots whose skills are drawn uniformly from
 * the provided IPilotSkillTemplate ranges; not persisted anywhere.
 *
 * All returned pilots are PilotType.Statblock so they do not touch the
 * persistent store.
 *
 * @design D6 — template-synthesis, no store writes
 */

import type { SeededRandom } from '@/simulation/core/SeededRandom';
import type { PilotSkillTemplate } from '@/types/encounter/EncounterInterfaces';

import {
  type IPilot,
  type IPilotSkills,
  PilotStatus,
  PilotType,
} from '@/types/pilot/PilotInterfaces';

import { type IPilotSkillTemplate, resolveBand } from './pilotSkillBands';

// =============================================================================
// Public Types
// =============================================================================

/**
 * Options for the random pilot generator.
 */
export interface IRandomPilotOptions {
  /** How many pilots to generate */
  readonly count: number;
  /** Seeded RNG instance (injected for determinism) */
  readonly random: SeededRandom;

  /**
   * Skill template for synthesized pilots.
   * Required: the generator throws without it.
   */
  readonly skillTemplate?: IPilotSkillTemplate | PilotSkillTemplate;

  /**
   * Optional name prefix for synthesized pilots.
   * Default: "Pilot".
   */
  readonly namePrefix?: string;
}

/**
 * Result of pilot generation.
 */
export interface IRandomPilotResult {
  /** The generated pilots */
  readonly pilots: readonly IPilot[];
}

// =============================================================================
// Internal Helpers
// =============================================================================

/**
 * Draw a uniform integer in [min, max] inclusive.
 */
function uniformInt(min: number, max: number, random: SeededRandom): number {
  // Math.floor covers the full [min, max] inclusive range
  return Math.floor(random.next() * (max - min + 1)) + min;
}

/**
 * Synthesize a single ephemeral pilot from a skill template range.
 * The returned pilot is PilotType.Statblock with no career or awards.
 */
function synthesizePilot(
  template: IPilotSkillTemplate,
  index: number,
  namePrefix: string,
  random: SeededRandom,
  now: string,
): IPilot {
  const gunnery = uniformInt(
    template.gunneryRange[0],
    template.gunneryRange[1],
    random,
  );
  const piloting = uniformInt(
    template.pilotingRange[0],
    template.pilotingRange[1],
    random,
  );

  const skills: IPilotSkills = { gunnery, piloting };

  return {
    id: `synth-pilot-${Math.floor(random.next() * 1_000_000_000)}-${index}-${Math.floor(random.next() * 1_000_000)}`,
    name: `${namePrefix} ${index + 1}`,
    type: PilotType.Statblock,
    status: PilotStatus.Active,
    skills,
    wounds: 0,
    abilities: [],
    createdAt: now,
    updatedAt: now,
  };
}

// =============================================================================
// Public Generator
// =============================================================================

/**
 * Generate a set of IPilot objects (D6).
 *
 *   Creates `count` brand-new Statblock pilots with gunnery and piloting
 *   drawn uniformly from the template's ranges. The template may be an
 *   IPilotSkillTemplate (range object) or a PilotSkillTemplate enum value
 *   (which is resolved via pilotSkillBands.resolveBand). Mixed enum picks
 *   a random band per pilot to produce varied skill distribution.
 *
 * @throws {Error} when skillTemplate is missing.
 */
export function generateRandomPilots(
  opts: IRandomPilotOptions,
): IRandomPilotResult {
  const { count, random } = opts;

  const rawTemplate = opts.skillTemplate;
  if (rawTemplate === undefined) {
    throw new Error('randomPilotGenerator: skillTemplate is required');
  }

  const namePrefix = opts.namePrefix ?? 'Pilot';
  const now = new Date().toISOString();
  const pilots: IPilot[] = [];

  for (let i = 0; i < count; i++) {
    // Resolve per-pilot when Mixed (each pilot may get a different band)
    let band: IPilotSkillTemplate;
    if (typeof rawTemplate === 'string') {
      // PilotSkillTemplate enum value — resolve via skill bands
      band = resolveBand(rawTemplate as PilotSkillTemplate, () =>
        random.next(),
      );
    } else {
      // Already an IPilotSkillTemplate with explicit ranges
      band = rawTemplate;
    }
    pilots.push(synthesizePilot(band, i, namePrefix, random, now));
  }

  return { pilots };
}
