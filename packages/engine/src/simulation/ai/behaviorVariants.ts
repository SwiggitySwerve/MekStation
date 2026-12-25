/**
 * Named AI behavior variant registry.
 *
 * Per `add-encounter-swarm-harness` design D4: exposes four preset
 * `IBotBehavior` configurations the swarm harness selects by name via
 * `--ai-side-a` / `--ai-side-b` CLI flags.
 *
 * The `default` preset mirrors `DEFAULT_BEHAVIOR` from `types.ts` exactly
 * so any existing callsite that does not opt into a variant produces
 * byte-identical battle traces to the pre-swarm code.
 */

import type { IBotBehavior } from './types';

/** Union of valid variant names accepted by the CLI swarm runner. */
export type AIVariantName =
  | 'default'
  | 'aggressive'
  | 'defensive'
  | 'skirmisher';

/**
 * Registry of named behavior presets.
 *
 * - `default`:    safeHeatThreshold 13, as DEFAULT_BEHAVIOR.
 * - `aggressive`: safeHeatThreshold 18, fires hotter.
 * - `defensive`:  safeHeatThreshold 10, drops its hottest weapons sooner.
 * - `skirmisher`: safeHeatThreshold 11, between the two.
 *
 * Per `add-ai-terrain-aware-movement` design D3, each preset also pins an AI
 * difficulty `tier` so existing callers that select a variant inherit a
 * matching depth without any further wiring:
 *
 * - `default` → `Regular`:    legacy straight-line move scorer, byte-for-byte
 *                             identical to the pre-change bot (golden traces
 *                             run on this tier).
 * - `aggressive` → `Veteran`: enables the terrain-cost pathfinder and the
 *                             cover / LOS-denial / terrain-cost scoring terms.
 * - `defensive` → `Veteran`:  a defensive bot benefits most from cover and
 *                             LOS-denial, so it also runs the pathfinder tier.
 * - `skirmisher` → `Veteran`: skirmishers exploit terrain to reposition, so
 *                             they too run the pathfinder tier.
 *
 * Only `default` keeps the legacy `Regular` tier so the determinism golden
 * traces — which use the `default` preset — stay stable.
 */
export const BEHAVIOR_VARIANTS: Readonly<Record<AIVariantName, IBotBehavior>> =
  {
    default: {
      retreatEdge: 'nearest',
      safeHeatThreshold: 13,
      tier: 'Regular',
    },
    aggressive: {
      retreatEdge: 'nearest',
      safeHeatThreshold: 18,
      tier: 'Veteran',
    },
    defensive: {
      retreatEdge: 'nearest',
      safeHeatThreshold: 10,
      tier: 'Veteran',
    },
    skirmisher: {
      retreatEdge: 'nearest',
      safeHeatThreshold: 11,
      tier: 'Veteran',
    },
  };

/**
 * Look up a behavior preset by name. Throws an explicit error when the name
 * is not in the registry so callers get a clear diagnostic rather than a
 * silent `undefined` access.
 *
 * Per spec scenario "Variant lookup with unknown name throws".
 */
export function getBehaviorVariant(name: AIVariantName): IBotBehavior {
  const variant = BEHAVIOR_VARIANTS[name];
  // The TypeScript type already constrains `name` to AIVariantName, but
  // the check is retained for runtime safety when the value comes from
  // an untyped source (e.g. CLI flag parsing).
  if (!variant) {
    throw new Error(
      `Unknown AI variant: "${name}". Valid variants: ${Object.keys(BEHAVIOR_VARIANTS).join(', ')}`,
    );
  }
  return variant;
}
