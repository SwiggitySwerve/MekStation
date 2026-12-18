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
 * In the compact battle the commit controls move to the panel footer, away
 * from the volley list and ledger. There a one-line summary (weapons,
 * primary target, projected heat), the blocked hint and any refusal travel
 * with them so the decision reads beside Fire. The desktop band already
 * shows those panels next to Fire and gets no duplicate summary.
 *
 * @spec openspec/changes/attack-phase-intent-composer/specs/tactical-attack-intent/spec.md
 * @spec openspec/specs/tactical-attack-intent/spec.md
 * @spec openspec/changes/immersive-mobile-battle/specs/tactical-map-interface/spec.md
 */

import React from 'react';

import { AppIcon } from '@/components/ui/AppIcon';

import type { IResolverGroupLine, IThresholdChip } from './composer.types';

import { BattleOutlet, useBattleSurface } from '../compactBattle/BattleSurface';
import {
  CONSEQUENCE_GLYPH,
  CONSEQUENCE_LABEL,
  CONSEQUENCE_TEXT,
  FOCUS_RING,
  SECTION_LABEL,
} from './composer.theme';

export interface VolleyResolverProps {
  readonly groups: readonly IResolverGroupLine[];
  readonly fireEnabled: boolean;
  /** Player-facing enablement hint shown NEXT TO Fire while disabled. */
  readonly fireHint: string | null;
  /** Focused working target, named while no weapon is assigned. */
  readonly targetName?: string | null;
  /** Ledger projected heat and its worst threshold state. */
  readonly projectedHeat?: number;
  readonly heatState?: IThresholdChip['state'];
  readonly refusal?: string | null;
  readonly onFire: () => void;
  readonly onHoldFire: () => void;
}

export function VolleyResolver({
  groups,
  fireEnabled,
  fireHint,
  targetName = null,
  projectedHeat,
  heatState = 'safe',
  refusal,
  onFire,
  onHoldFire,
}: VolleyResolverProps): React.ReactElement {
  const compact = useBattleSurface() !== null;
  return (
    <div
      className="flex min-w-0 flex-col gap-1.5"
      data-testid="attack-volley-resolver"
      role="group"
      aria-label="Volley resolver"
    >
      <span className={SECTION_LABEL}>Volley</span>
      <div className="flex min-w-0 flex-col gap-0.5 overflow-y-auto lg:@min-[36rem]:max-h-[3.25rem]">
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
      <BattleOutlet into="commit">
        <div className="mt-auto flex w-full min-w-0 flex-col gap-1.5">
          {compact && (
            <CommitSummary
              groups={groups}
              targetName={targetName}
              projectedHeat={projectedHeat}
              heatState={heatState}
            />
          )}
          {refusal && (
            <p role="alert" className="text-tactical-warning text-xs">
              Volley declined.{' '}
              {refusal.charAt(0).toUpperCase() + refusal.slice(1)}. Adjust your
              orders and try again.
            </p>
          )}
          <div className="flex w-full items-stretch gap-1.5">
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
      </BattleOutlet>
    </div>
  );
}

/**
 * What Fire commits: weapon count, primary target (+others) and heat. Heat
 * carries its threshold as colour, the ledger chip glyph and spoken words.
 */
function CommitSummary({
  groups,
  targetName,
  projectedHeat,
  heatState,
}: {
  readonly groups: readonly IResolverGroupLine[];
  readonly targetName: string | null;
  readonly projectedHeat: number | undefined;
  readonly heatState: IThresholdChip['state'];
}): React.ReactElement {
  const weapons = groups.reduce((sum, group) => sum + group.weaponCount, 0);
  const primary = groups.find((group) => group.isPrimary) ?? groups[0];
  const target = primary?.targetName ?? targetName;
  return (
    <p
      className="text-tactical-text-strong flex min-w-0 items-baseline gap-2 text-[13px] leading-5"
      data-testid="volley-commit-summary"
    >
      <span className="min-w-0 truncate" title={target ?? undefined}>
        <span className="tabular-nums">
          {weapons === 0
            ? 'No weapons'
            : `${weapons} weapon${weapons === 1 ? '' : 's'}`}
        </span>
        {' → '}
        {target ?? 'no target'}
        {groups.length > 1 && ` +${groups.length - 1}`}
      </span>
      {projectedHeat !== undefined && (
        <span
          className={`ml-auto flex flex-none items-center gap-1 self-center font-semibold tabular-nums ${CONSEQUENCE_TEXT[heatState]}`}
          data-testid="volley-commit-heat"
          data-heat-state={heatState}
        >
          {heatState !== 'safe' && (
            <AppIcon
              name={CONSEQUENCE_GLYPH[heatState]}
              size="inline"
              aria-hidden="true"
            />
          )}
          Heat {projectedHeat}
          <span className="sr-only">, {CONSEQUENCE_LABEL[heatState]}</span>
        </span>
      )}
    </p>
  );
}

export default VolleyResolver;
