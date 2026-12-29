import React, { useLayoutEffect, useRef, useState } from 'react';

import { AppIcon } from '@/components/ui/AppIcon';
import { LogSign } from '@/components/ui/Log';

import type { IShotResult } from './TurnReadout';

import { useBattleSurface } from '../compactBattle/BattleSurface';
import { shotRoll } from '../rollReadout';
import { ShotRoll } from '../ShotRoll';
import { shortDisplayName } from '../tabletop/labelNames';
import { weaponDisplayName } from '../weaponDisplayName';
import { shotLocationCodes, type IAttackSummary } from './shotSummary';
import styles from './VolleyEdge.module.css';

interface IShotSummaryButtonProps {
  readonly result: IShotResult;
  readonly summary: IAttackSummary;
  readonly target?: string;
  readonly position: React.ReactNode;
  readonly verdict: React.ReactNode;
  readonly reportId: string;
  readonly children: (weaponClipped: boolean) => React.ReactNode;
}

/** The visible shot uses the same short names as the map. Its full report
 * describes the disclosure even while closed. */
export function ShotSummaryButton({
  result,
  summary,
  target,
  position,
  verdict,
  reportId,
  children,
}: IShotSummaryButtonProps): React.ReactElement {
  const [open, setOpen] = useState(false);
  const weapon = useRef<HTMLSpanElement>(null);
  const [weaponClipped, setWeaponClipped] = useState(false);
  useLayoutEffect(() => {
    const element = weapon.current;
    if (!open || !element) return;
    const measure = () =>
      setWeaponClipped(element.scrollWidth > element.clientWidth);
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [open, result.sequence, summary.weapon]);
  const labels = useBattleSurface()?.mapLabels;
  // Only a name supplied with the shot authorizes its corresponding map tag.
  const tag = target ? labels?.get(result.shot.targetId) : undefined;
  const name =
    tag?.base ?? (target ? shortDisplayName(target, target) : 'Target');
  const detailsLabel = open ? 'Hide Shot Details' : 'Show Shot Details';
  const location = shotLocationCodes(result.shot);
  return (
    <>
      <button
        type="button"
        className={styles.summary}
        data-testid="shot-summary"
        title={detailsLabel}
        aria-controls={reportId}
        aria-describedby={`${reportId}-sentence`}
        aria-expanded={open}
        onClick={() => setOpen((wasOpen) => !wasOpen)}
      >
        <span className={styles.heading}>
          {position}{' '}
          {result.destroyed ? (
            <strong className={styles.loss}>Target destroyed</strong>
          ) : summary.damage !== undefined ? (
            <strong className={styles.damage}>
              {summary.damage}{' '}
              <LogSign icon="impact" word="damage" title="Damage" />
            </strong>
          ) : (
            verdict
          )}
          <AppIcon name={open ? 'chevron-up' : 'chevron-down'} size="inline" />
        </span>
        <span className={styles.reading} data-testid="shot-reading">
          <span ref={weapon} className={styles.weapon}>
            {weaponDisplayName(summary.weapon)}
          </span>
          {' → '}
          <span className={styles.target}>{name}</span>
          {tag?.ordinal != null && (
            <span className={styles.ordinal} data-testid="shot-target-number">
              {' '}
              {tag.ordinal}
            </span>
          )}
          {location && <span className={styles.location}> {location}</span>}
          {summary.roll && (
            <strong
              className={styles.comparison}
              role="img"
              aria-label={summary.roll.trim()}
            >
              {' '}
              <ShotRoll
                value={shotRoll(result.shot.roll, result.shot.toHitNumber)}
              />
            </strong>
          )}
        </span>
      </button>
      <div className={styles.reportSlot} hidden={!open}>
        {children(weaponClipped)}
      </div>
    </>
  );
}
