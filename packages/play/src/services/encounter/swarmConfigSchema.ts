/**
 * Swarm Configuration Schema
 *
 * Zod-validated shape for `scripts/swarm-configs/*.json` files consumed by
 * the CLI swarm runner (`scripts/run-simulation.ts --config <path>`).
 *
 * D9: JSON config file is the primary input; CLI flags override individual
 * keys. D10: sequential execution only — no worker_threads.
 *
 * @spec openspec/changes/add-encounter-swarm-harness/specs/quick-session/spec.md
 */

import { z } from 'zod';

import { logger } from '@/utils/logger';

/**
 * Per `replace-biome-none-placeholder` (closes playtest gap #5): the four
 * canonical biome variants. The placeholder `'none'` value is no longer
 * a member of the union — legacy callers that pass `'none'` receive a
 * deterministic fallback to `'temperate'` with a console.warn (see
 * `normalizeTerrainBiome` below).
 *
 * Aligned with `BiomeType` in `packages/engine/src/utils/gameplay/terrainGeneratorTypes.ts`,
 * minus the two callers don't currently exercise from swarm configs
 * (`arctic` and `jungle` remain valid in the terrain generator but were
 * never wired through the swarm config surface; future scenarios extend
 * this union when needed).
 */
export const CANONICAL_BIOMES = [
  'temperate',
  'desert',
  'mountain',
  'urban',
] as const;

export type CanonicalBiome = (typeof CANONICAL_BIOMES)[number];

/**
 * Per `replace-biome-none-placeholder` (closes playtest gap #5): the
 * boundary normalizer for swarm-config `terrainBiome` values. The
 * placeholder `'none'` was a "no biome assigned" sentinel that the
 * BiomeGenerator could not produce well-formed terrain for. Phase-1
 * smoke sweeps excluded `'none'` from their matrices for exactly this
 * reason.
 *
 * Behavior:
 *   - `'none'` (legacy) → emits a `console.warn` identifying the offending
 *     caller and returns `'temperate'`. The warning is mandatory — silent
 *     fallback would let regressions in legacy data sit invisible in CI.
 *   - any other value not in `CANONICAL_BIOMES` → throws (caught upstream
 *     by the validator surface, which converts to a user-facing error).
 *   - a valid canonical biome → returned unchanged.
 */
export function normalizeTerrainBiome(value: string): CanonicalBiome {
  if (value === 'none') {
    logger.warn(
      `[swarmConfigSchema] biome 'none' is no longer supported — falling back to 'temperate'. ` +
        `Update the calling config (or omit terrainBiome to accept the default).`,
    );
    return 'temperate';
  }
  if ((CANONICAL_BIOMES as readonly string[]).includes(value)) {
    return value as CanonicalBiome;
  }
  throw new Error(
    `biome '${value}' is no longer supported — use one of ` +
      `${CANONICAL_BIOMES.join(', ')}. See openspec change ` +
      `replace-biome-none-placeholder for the migration path.`,
  );
}

// =============================================================================
// Field rules
// =============================================================================

/**
 * A whole number of at least `min`. The message states the rule because the
 * command line shows it to whoever typed the value.
 */
export function wholeNumber(min: 0 | 1): z.ZodNumber {
  const error = `must be a whole number, ${min} or more`;
  return z.number({ error }).int({ error }).min(min, { error });
}

/** One of `values`; the message lists them. */
export function oneOf<const T extends readonly [string, ...string[]]>(
  values: T,
): z.ZodEnum<z.core.util.ToEnum<T[number]>> {
  return z.enum(values, { error: `must be one of ${values.join(', ')}` });
}

/** Text with at least one character; `what` names it in the message. */
export function nonEmptyText(what: string): z.ZodString {
  const error = `must be ${what}`;
  return z.string({ error }).min(1, { error });
}

const AI_VARIANTS = [
  'default',
  'aggressive',
  'defensive',
  'skirmisher',
] as const;

// =============================================================================
// Per-side configuration schema
// =============================================================================

/**
 * Configuration for one side of a swarm duel.
 * All filters are optional; omitting a filter means "any value is acceptable".
 */
export const SwarmSideConfigSchema = z.object({
  /** Target total BV for the generated force */
  bvBudget: wholeNumber(1),
  /** Number of units to generate for this side */
  unitCount: wholeNumber(1),
  /**
   * AI behavior variant key. Must match a registered AIVariantName from
   * behaviorVariants.ts.
   */
  aiVariant: oneOf(AI_VARIANTS),
  /**
   * Pilot generation strategy. Only 'template' (synthesize fresh pilots from
   * the skill band) is accepted: the runner is handed no pilot vault, so a
   * 'vault' run would give every pilot the 4/5 fallback.
   */
  pilotStrategy: z
    .enum(['template'], {
      error: 'must be template (the runner has no pilot vault to sample)',
    })
    .default('template'),
  /** Minimum unit tonnage filter (inclusive). Omit to skip. */
  tonnageMin: wholeNumber(0).optional(),
  /** Maximum unit tonnage filter (inclusive). Omit to skip. */
  tonnageMax: wholeNumber(1).optional(),
  /**
   * Era year, as text (e.g. "3050"). Only units with entry.year <= this value
   * are eligible. Omit to allow all eras.
   */
  era: z
    .string()
    .regex(/^\d{4}$/, { error: 'must be a 4-digit year such as 3050' })
    .optional(),
  /**
   * Tech base filter. "IS" = Inner Sphere only, "Clan" = Clan only,
   * "Mixed" (or omitted) = no filter applied.
   */
  techBase: oneOf(['IS', 'Clan', 'Mixed']).optional(),
  /**
   * Pilot skill band for template-synthesis strategy.
   * Maps to SKILL_BAND_MAP in pilotSkillBands.ts.
   * Default: 'regular' (gunnery 4–5 / piloting 5–6).
   */
  pilotSkillBand: oneOf(['green', 'regular', 'veteran', 'elite']).default(
    'regular',
  ),
});

export type SwarmSideConfig = z.infer<typeof SwarmSideConfigSchema>;

// =============================================================================
// Top-level swarm configuration schema
// =============================================================================

/**
 * Top-level config for a swarm run. Consumed by
 * `scripts/run-simulation.ts --config <path>`.
 *
 * All keys except `sideA` and `sideB` have sane defaults so a minimal config
 * only needs to specify the two sides and a seed.
 */
export const SwarmConfigSchema = z.object({
  /** Total number of sequential simulations to run */
  runs: wholeNumber(1),
  /**
   * Base RNG seed. Run i receives seed = seed + i, so all runs are
   * deterministically reproducible from this single value.
   */
  seed: wholeNumber(0),
  /** Hex-grid radius for the generated map. Default: 12. */
  mapRadius: wholeNumber(1).default(12),
  /**
   * Terrain biome name. Per `replace-biome-none-placeholder` (closes
   * playtest gap #5): valid values are the four canonical variants
   * (`temperate`, `desert`, `mountain`, `urban`). The legacy placeholder
   * `'none'` is no longer accepted — the `terrainBiome` field passes
   * through `normalizeTerrainBiome` at the boundary which warns and
   * falls back to `'temperate'` for legacy `'none'` configs, and rejects
   * any other unknown value as a validation issue that lists the biomes.
   *
   * Default: `'temperate'` (replaces the legacy `'none'` sentinel).
   */
  terrainBiome: z
    .string()
    .default('temperate')
    .transform((value, ctx) => {
      try {
        return normalizeTerrainBiome(value);
      } catch (error) {
        ctx.addIssue({
          code: 'custom',
          message: error instanceof Error ? error.message : String(error),
        });
        return z.NEVER;
      }
    }),
  /** Side A configuration (player side) */
  sideA: SwarmSideConfigSchema,
  /** Side B configuration (opponent side) */
  sideB: SwarmSideConfigSchema,
  /** Output file path for the results JSON. Default: './swarm-output.json'. */
  output: nonEmptyText('a file path').default('./swarm-output.json'),
});

export type SwarmConfig = z.infer<typeof SwarmConfigSchema>;
