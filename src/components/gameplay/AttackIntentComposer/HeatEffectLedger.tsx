/**
 * HeatEffectLedger (change `attack-phase-intent-composer`, phase 2,
 * task 2.3).
 *
 * Live totals for the composed volley — weapon heat over banked movement
 * heat, net heat after dissipation, expected damage, volley hit
 * probability — plus the ALWAYS-VISIBLE threshold chips (`attack-phase-intent-composer` design D10):
 * the Shutdown and Ammo chips are permanent fixtures whose STATE changes
 * (safe / risk / auto), never their presence, so the player always knows
 * where the thresholds sit. Legal-but-hot compositions are NEVER blocked
 * here — heat is a strategic resource (Live Feasibility Gating Never
 * Blocks Heat).
 *
 * Projected heat leads the panel and carries the worst threshold
 * consequence, so the cost of the volley reads before the detail.
 *
 * All numbers arrive via the pure ledger model (`buildLedgerModel`) —
 * heat SSOT (`packages/engine/src/constants/heat.ts`) + phase-1 totals.
 */

import React from 'react';

import { AppIcon } from '@/components/ui/AppIcon';

import type { ILedgerModel } from './AttackIntentComposer.model';
import type { IThresholdChip } from './composer.types';

import {
  CONSEQUENCE_GLYPH,
  CONSEQUENCE_TEXT,
  SECTION_LABEL,
  worstChipState,
} from './composer.theme';

export interface HeatEffectLedgerProps {
  readonly model: ILedgerModel;
}

const CHIP_STATE_CLASSES: Record<IThresholdChip['state'], string> = {
  safe: 'border-tactical-border text-tactical-text-secondary',
  risk: 'border-tactical-allied/60 bg-tactical-allied/12 text-tactical-allied',
  auto: 'border-tactical-opposing/70 bg-tactical-opposing/12 text-tactical-opposing',
};

function ThresholdChip({
  chip,
}: {
  readonly chip: IThresholdChip;
}): React.ReactElement {
  return (
    <span
      className={`flex min-w-0 items-center gap-1.5 rounded border px-1.5 py-0.5 text-[11px] leading-4 ${CHIP_STATE_CLASSES[chip.state]}`}
      data-testid={`ledger-chip-${chip.id}`}
      data-chip-state={chip.state}
      role="status"
      aria-label={`${chip.label}: ${chip.detail}`}
      title={chip.detail}
    >
      <AppIcon
        name={CONSEQUENCE_GLYPH[chip.state]}
        size="inline"
        aria-hidden="true"
      />
      <span className="font-semibold">{chip.label}</span>
      <span className="min-w-0 opacity-90">{chip.detail}</span>
    </span>
  );
}

/** One label-over-value stat; the space keeps "Label value" as text. */
function Stat({
  testId,
  label,
  children,
  emphasis = false,
  className = '',
  ...rest
}: {
  readonly testId: string;
  readonly label: string;
  readonly children: React.ReactNode;
  readonly emphasis?: boolean;
  readonly className?: string;
} & React.HTMLAttributes<HTMLSpanElement>): React.ReactElement {
  return (
    <span
      className={`flex min-w-0 flex-col leading-tight ${className}`}
      data-testid={testId}
      {...rest}
    >
      <span className="text-tactical-text-muted truncate text-[10px] tracking-wide uppercase">
        {label}
      </span>{' '}
      <span
        className={`font-semibold tabular-nums ${
          emphasis ? 'text-lg leading-6' : 'text-sm'
        }`}
      >
        {children}
      </span>
    </span>
  );
}

export function HeatEffectLedger({
  model,
}: HeatEffectLedgerProps): React.ReactElement {
  const { totals, projectedHeat, coolantPod, chips } = model;
  const heatState = worstChipState(chips);
  return (
    <div
      className="flex min-w-0 flex-col gap-1.5"
      data-testid="attack-heat-ledger"
      role="group"
      aria-label="Heat and effect ledger"
    >
      <span className={SECTION_LABEL}>Heat &amp; Effect</span>
      <div className="text-tactical-text grid grid-cols-3 gap-x-3 gap-y-1">
        {projectedHeat !== undefined && (
          <>
            <Stat
              testId="ledger-projected-heat"
              label="projected"
              emphasis
              data-heat-state={heatState}
              className={CONSEQUENCE_TEXT[heatState]}
            >
              {projectedHeat}
            </Stat>
            <Stat testId="ledger-net-heat" label="net" emphasis>
              <span
                className={totals.netHeat > 0 ? 'text-tactical-primary' : ''}
              >
                {totals.netHeat > 0 ? `+${totals.netHeat}` : totals.netHeat}
              </span>
            </Stat>
          </>
        )}
        <Stat testId="ledger-volley-probability" label="volley" emphasis>
          {Math.round(totals.volleyHitProbability)}%
        </Stat>
        {projectedHeat !== undefined && (
          <>
            <Stat testId="ledger-weapon-heat" label="Volley heat">
              {totals.weaponHeat}
            </Stat>
            <Stat
              testId="ledger-total-heat"
              label="Generated"
              title="Total generated heat"
            >
              {totals.totalHeat}
            </Stat>
            {coolantPod !== undefined && (
              <Stat
                testId="ledger-coolant-pod"
                label="Coolant Pod"
                title="A coolant pod is used in the Heat Phase"
              >
                −{coolantPod}
              </Stat>
            )}
          </>
        )}
        <Stat testId="ledger-expected-damage" label="exp. dmg">
          {totals.expectedDamage.toFixed(1)}
        </Stat>
      </div>
      <div className="flex min-w-0 flex-col gap-1">
        {chips.map((chip) => (
          <ThresholdChip key={chip.id} chip={chip} />
        ))}
      </div>
    </div>
  );
}
