import React, { useState } from 'react';

import type { IAttackIntentState } from '@/types/gameplay';

import { AppIcon } from '@/components/ui/AppIcon';
import { useGameplaySelector } from '@/stores/useGameplayStore';

import type { ICompactShooting } from '../compactBattle/useBattleShots';

import styles from './ShootingControls.module.css';
import { HoldFire } from './ShotTotal';

interface IFacingStepProps {
  readonly children: React.ReactNode;
  readonly step: NonNullable<ICompactShooting['facingStep']>;
  readonly intent: IAttackIntentState;
  /** A changed facing starts a new volley. */
  readonly onClear: () => void;
  readonly onHold: () => void;
  readonly disabled: boolean;
  readonly torso: boolean;
  /** Room on the map for what follows this step. */
  readonly reserve: React.ReactNode;
}

/** Turning previews the real arc. Locking the same direction preserves the
 * draft. A different direction must never silently discard queued shots. */
export function FacingStep({
  children,
  step,
  intent,
  onClear,
  onHold,
  disabled,
  torso,
  reserve,
}: IFacingStepProps): React.ReactElement {
  const initial = step.beforeEdit ?? intent;
  const [confirming, setConfirming] = useState(false);
  const clearIntent = useGameplaySelector((s) => s.clearAttackIntent);
  const twist = useGameplaySelector((s) => s.setComposedTwist);
  const changed =
    initial.composedTwist !== intent.composedTwist ||
    (initial.composedFrontTurret ?? null) !==
      (intent.composedFrontTurret ?? null);
  const count = intent.assignments.length;
  function apply(draft: IAttackIntentState) {
    twist(draft.composedTwist);
    if (draft.composedFrontTurret != null || intent.composedFrontTurret != null)
      twist(draft.composedFrontTurret ?? null, 'front');
  }
  function lock() {
    if (disabled) return;
    if (changed && count && !confirming) {
      setConfirming(true);
      return;
    }
    if (changed) {
      onClear();
      clearIntent();
      apply(intent);
    }
    step.lock();
  }
  return (
    <div
      className={styles.facingStep}
      data-testid="shot-facing"
      data-map-fit-inset
    >
      {reserve}
      {confirming ? (
        <>
          <strong role="alert" className={styles.question}>
            Changing facing clears {count === 1 ? '1 shot' : count + ' shots'}.
          </strong>
          <button
            type="button"
            className={styles.button}
            aria-label="Back"
            title="Back"
            onClick={() => setConfirming(false)}
          >
            <AppIcon name="close" size="inline" />
          </button>
        </>
      ) : (
        <>
          <div className={styles.facingTitle}>
            <strong className={styles.facingLabel}>
              {torso ? 'Torso Facing' : 'Facing'}
            </strong>
            {step.beforeEdit ? (
              <button
                type="button"
                className={styles.button}
                aria-label="Cancel facing change"
                title="Cancel facing change"
                onClick={() => {
                  apply(initial);
                  step.lock();
                }}
              >
                <AppIcon name="close" size="inline" />
              </button>
            ) : (
              <HoldFire disabled={disabled} onHold={onHold} />
            )}
          </div>
          {children}
        </>
      )}
      <button
        type="button"
        className={styles.lock}
        disabled={disabled}
        onClick={lock}
        data-testid="lock-facing"
        aria-label={confirming ? 'Clear and Lock' : 'Lock Facing'}
        title={confirming ? 'Clear and Lock' : 'Lock Facing'}
      >
        <AppIcon name="lock" />
      </button>
    </div>
  );
}
