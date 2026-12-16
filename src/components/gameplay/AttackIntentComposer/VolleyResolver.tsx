/**
 * VolleyResolver (change `attack-phase-intent-composer`, phase 2,
 * task 2.4).
 *
 * The composed-volley summary + the two EXPLICIT commit controls:
 *  - Fire — commits the whole volley atomically (composed twist first,
 *    then one declaration group per target, primary first, locked once).
 *    Disabled with a player-facing hint until at least one LEGAL
 *    assignment exists. The composer never auto-fires. It is the band's
 *    primary action and comes first in reading and tab order.
 *  - Hold Fire — the explicit decline-to-attack action (never a silent
 *    timeout): locks the activation with zero declarations.
 *
 * @spec openspec/changes/attack-phase-intent-composer/specs/tactical-attack-intent/spec.md
 */

import React from 'react';

import type { IResolverGroupLine } from './composer.types';

import { FOCUS_RING, SECTION_LABEL } from './composer.theme';

export interface VolleyResolverProps {
  readonly groups: readonly IResolverGroupLine[];
  readonly fireEnabled: boolean;
  /** Player-facing enablement hint shown NEXT TO Fire while disabled. */
  readonly fireHint: string | null;
  readonly onFire: () => void;
  readonly onHoldFire: () => void;
}

export function VolleyResolver({
  groups,
  fireEnabled,
  fireHint,
  onFire,
  onHoldFire,
}: VolleyResolverProps): React.ReactElement {
  return (
    <div
      className="flex min-w-0 flex-col gap-1.5"
      data-testid="attack-volley-resolver"
      role="group"
      aria-label="Volley resolver"
    >
      <span className={SECTION_LABEL}>Volley</span>
      <div className="flex min-w-0 flex-col gap-0.5 overflow-y-auto lg:max-h-[3.25rem]">
        {groups.length === 0 && (
          <span
            className="text-tactical-text-muted text-xs"
            data-testid="volley-resolver-empty"
          >
            No weapons assigned.
          </span>
        )}
        {groups.map((group) => (
          <span
            key={group.targetId}
            className="text-tactical-text-strong flex min-w-0 items-baseline gap-1.5 text-[13px] leading-5"
            data-testid={`volley-group-${group.targetId}`}
            data-volley-primary={group.isPrimary ? 'true' : undefined}
          >
            <span className="flex-none tabular-nums">
              {group.weaponCount} weapon{group.weaponCount === 1 ? '' : 's'}
            </span>
            <span className="min-w-0 truncate" title={group.targetName}>
              {' → '}
              {group.targetName}
            </span>
            {group.isPrimary ? (
              <span className="text-tactical-primary flex-none text-[10px] font-semibold tracking-wide uppercase">
                primary
              </span>
            ) : (
              <span className="text-tactical-allied flex-none text-[10px] font-semibold tracking-wide uppercase">
                secondary
              </span>
            )}
          </span>
        ))}
      </div>
      <div className="mt-auto flex items-stretch gap-1.5">
        <button
          type="button"
          disabled={!fireEnabled}
          onClick={() => {
            if (fireEnabled) onFire();
          }}
          data-testid="volley-fire-button"
          data-primary-action="true"
          aria-disabled={!fireEnabled}
          aria-describedby={!fireEnabled ? 'volley-fire-hint' : undefined}
          className={`min-h-11 flex-1 rounded px-4 text-sm font-bold tracking-wide uppercase transition-colors lg:pointer-fine:min-h-10 ${FOCUS_RING} ${
            fireEnabled
              ? 'bg-tactical-primary text-tactical-surface hover:bg-tactical-primary-hover cursor-pointer shadow-[0_0_0_1px_var(--tactical-primary),0_0_14px_-4px_var(--tactical-primary)]'
              : 'border-tactical-border-strong/60 text-tactical-text-muted cursor-not-allowed border border-dashed bg-transparent'
          }`}
        >
          Fire
        </button>
        <button
          type="button"
          onClick={onHoldFire}
          data-testid="volley-hold-fire-button"
          className={`border-tactical-border-strong bg-tactical-surface-raised text-tactical-text hover:border-tactical-text-muted hover:bg-tactical-surface-hover min-h-11 flex-none cursor-pointer rounded border px-3 text-sm font-medium transition-colors lg:pointer-fine:min-h-10 ${FOCUS_RING}`}
        >
          Hold Fire
        </button>
      </div>
      {!fireEnabled && fireHint && (
        <span
          id="volley-fire-hint"
          className="text-tactical-text-secondary text-[11px] leading-4"
          data-testid="volley-fire-hint"
        >
          {fireHint}
        </span>
      )}
    </div>
  );
}

export default VolleyResolver;
