/**
 * The whole volley in one row: its heat, Undo, and Fire with the number of
 * weapons. Hold Fire stands in for Undo's neighbour while nothing is aimed.
 */
import React from 'react';

import { AppIcon } from '@/components/ui/AppIcon';
import { plural } from '@/utils/formatting/plural';

import type { ILedgerModel } from './AttackIntentComposer.model';
import type { IResolverGroupLine } from './composer.types';

import styles from './ShootingControls.module.css';
import { ShotIcon } from './ShotSymbols';

export interface IShotTotalProps {
  readonly ledger: ILedgerModel;
  readonly groups: readonly IResolverGroupLine[];
  readonly names: ReadonlyMap<string, string>;
  readonly canFire: boolean;
  /** Why Fire cannot be pressed. */
  readonly hint: string | null;
  readonly nextStep?: string;
  readonly holdDisabled: boolean;
  readonly undo?: () => void;
  readonly onFire: () => void;
  readonly onHold: () => void;
  readonly children?: React.ReactNode;
}

/** Open from the start of the activation until a weapon is aimed. */
export function HoldFire({
  disabled,
  onHold,
}: {
  readonly disabled: boolean;
  readonly onHold: () => void;
}): React.ReactElement {
  return (
    <button
      type="button"
      className={styles.button}
      data-testid="volley-hold-fire-button"
      aria-label="Hold Fire"
      title="Hold Fire: end this activation without shooting"
      disabled={disabled}
      aria-describedby={disabled ? 'volley-fire-hint' : undefined}
      onClick={onHold}
    >
      <AppIcon name="hold-fire" />
    </button>
  );
}

export function ShotTotal({
  ledger,
  groups,
  names,
  canFire,
  hint,
  nextStep,
  holdDisabled,
  undo,
  onFire,
  onHold,
  children,
}: IShotTotalProps): React.ReactElement {
  const { totals, projectedHeat, coolantPod, chips } = ledger;
  const count = groups.reduce((sum, group) => sum + group.weaponCount, 0);
  const volley = groups
    .map(
      ({ targetId, weaponCount, isPrimary }) =>
        `${weaponCount} at ${names.get(targetId) ?? 'a hidden target'}` +
        (groups.length > 1 && isPrimary ? ' (primary)' : ''),
    )
    .join(', ');
  return (
    <div
      className={styles.total}
      role="group"
      aria-label="Volley"
      data-testid="shot-total"
    >
      {nextStep && projectedHeat === undefined && (
        <span className={styles.figure} data-map-fit-inset>
          {nextStep}
        </span>
      )}
      {projectedHeat !== undefined && (
        <div
          className={styles.heat}
          data-testid="attack-heat-ledger"
          data-map-fit-inset
        >
          <span className={styles.figure}>
            {nextStep}
            <span
              className="inline-flex items-center gap-1"
              data-testid="volley-commit-heat"
              role="img"
              aria-label={
                `Weapon heat +${totals.weaponHeat}, end heat ${projectedHeat}` +
                (coolantPod === undefined
                  ? ''
                  : `, a coolant pod cools ${coolantPod}`)
              }
              title={
                `Heat of these shots +${totals.weaponHeat}, all heat made ${totals.totalHeat}, ` +
                `left at the end of the round ${projectedHeat}` +
                (coolantPod === undefined
                  ? ''
                  : ` after a coolant pod cools ${coolantPod}`)
              }
            >
              <AppIcon name="flame" size="inline" />
              {(!nextStep || totals.weaponHeat !== 0) && (
                <>+{totals.weaponHeat} → </>
              )}
              <b>{projectedHeat}</b>
              {coolantPod !== undefined && <small>(−{coolantPod})</small>}
            </span>
          </span>
          {chips.map((chip) => (
            <small
              key={chip.id}
              className={
                // Only what can go wrong takes up room.
                chip.state === 'safe' ? styles.spoken : styles.figure
              }
              data-testid={'ledger-chip-' + chip.id}
              data-chip-state={chip.state}
              data-shot-symbol={chip.id}
              role="img"
              aria-label={chip.label + ' ' + chip.detail}
              title={chip.label + ': ' + chip.detail}
            >
              <ShotIcon symbol={chip.id} />
              {chip.state === 'safe' ? (
                <AppIcon name="check" size="inline" />
              ) : chip.state === 'auto' ? (
                '!'
              ) : (
                chip.targetNumber + '+'
              )}
            </small>
          ))}
        </div>
      )}
      <div className={styles.actions} data-map-fit-inset>
        {children}
        {undo && (
          <button
            type="button"
            className={styles.button}
            aria-label="Undo last order"
            title="Undo last order"
            data-testid="volley-undo-button"
            onClick={undo}
          >
            <AppIcon name="undo" />
          </button>
        )}
        {!count && <HoldFire disabled={holdDisabled} onHold={onHold} />}
        <button
          type="button"
          className={styles.primaryAction}
          data-testid="volley-fire-button"
          data-primary-action="true"
          aria-label={count ? `Fire ${plural(count, 'weapon')}` : 'Fire'}
          title={
            !canFire && hint
              ? hint
              : `Fire: ${volley}. Expected damage ${totals.expectedDamage.toFixed(1)}`
          }
          disabled={!canFire}
          aria-describedby={hint ? 'volley-fire-hint' : undefined}
          onClick={onFire}
        >
          <AppIcon name="check" />
          {count || null}
        </button>
      </div>
      {hint && (
        <span
          className={styles.spoken}
          id="volley-fire-hint"
          data-testid="volley-fire-hint"
        >
          {hint}
        </span>
      )}
    </div>
  );
}
