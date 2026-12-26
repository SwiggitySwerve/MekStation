/**
 * SPAList — `<SPABadge>` pills grouped by category.
 *
 * Used by:
 *   - The pilot detail page's read-only Special Abilities summary
 *     (expanded variant)
 *
 * Empty state: when the resolved badge count is zero, the list renders
 * nothing — no empty container, no "No abilities" line. Surfaces that
 * want an explicit empty message render their own.
 *
 * Resolution: each ability ref is resolved via `getOwnedSPADefinition`
 * (catalog entries and removed abilities). Unknown ids are dropped silently — same rule as
 * the badge itself, applied here so we can compute the empty-state
 * decision before mounting any DOM nodes.
 */

import React, { useMemo } from 'react';

import type { IPilotAbilityRef } from '@/types/pilot';
import type { ISPADefinition } from '@/types/spa/SPADefinition';

import { getOwnedSPADefinition } from '@/lib/spa';

import { SPABadge, type SPABadgeVariant } from './SPABadge';
import { SPA_CATEGORY_LABELS } from './SPAPicker/types';

// =============================================================================
// Props
// =============================================================================

/** Minimal ability shape the list can render — accepts both `IPilotAbilityRef`
 *  and a bare `{ abilityId }`. */
export interface ISPAListEntry {
  readonly abilityId: string;
  readonly designation?: IPilotAbilityRef['designation'];
  readonly xpSpent?: number;
}

export interface SPAListProps {
  /** Owned-ability refs in display order. */
  abilities: readonly ISPAListEntry[];
  /** Variant forwarded to each badge. */
  variant?: SPABadgeVariant;
  /** When true (default), badges expose a hover/focus tooltip. */
  withTooltip?: boolean;
  /** ARIA label for the list container. */
  ariaLabel?: string;
}

// =============================================================================
// Helpers
// =============================================================================

interface ResolvedEntry {
  readonly entry: ISPAListEntry;
  readonly spa: ISPADefinition;
}

/**
 * Resolve every entry against the canonical catalog and drop unknowns.
 * Memoised by the caller so we don't re-compute on every parent render.
 */
function resolveEntries(
  abilities: readonly ISPAListEntry[],
): readonly ResolvedEntry[] {
  const out: ResolvedEntry[] = [];
  for (const entry of abilities) {
    const spa = getOwnedSPADefinition(entry.abilityId);
    if (spa) out.push({ entry, spa });
  }
  return out;
}

// =============================================================================
// Component
// =============================================================================

/**
 * Render the list, with a small header per category.
 */
export function SPAList({
  abilities,
  variant = 'compact',
  withTooltip = true,
  ariaLabel = 'Special Pilot Abilities',
}: SPAListProps): React.ReactElement | null {
  // Memoised on the abilities reference so re-renders don't repeat lookups.
  const resolved = useMemo(() => resolveEntries(abilities), [abilities]);

  if (resolved.length === 0) return null;

  // Bucket by category, in the order the categories first appear.
  const grouped = new Map<string, ResolvedEntry[]>();
  for (const r of resolved) {
    const bucket = grouped.get(r.spa.category) ?? [];
    bucket.push(r);
    grouped.set(r.spa.category, bucket);
  }

  return (
    <div aria-label={ariaLabel} className="flex flex-col gap-3">
      {Array.from(grouped.entries()).map(([category, entries]) => (
        <section
          key={category}
          aria-label={`${SPA_CATEGORY_LABELS[category] ?? category} abilities`}
        >
          <h4 className="text-text-theme-secondary mb-1.5 text-xs font-semibold">
            {SPA_CATEGORY_LABELS[category] ?? category}
          </h4>
          <ul className="flex flex-wrap items-center gap-1.5">
            {entries.map(({ entry }) => (
              <li key={entry.abilityId}>
                <SPABadge
                  spaId={entry.abilityId}
                  designation={entry.designation}
                  xpSpent={entry.xpSpent}
                  variant={variant}
                  withTooltip={withTooltip}
                />
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
