import React, { useLayoutEffect, useRef, useState } from 'react';

import type { GameSide } from '@/types/gameplay';

import { SideMark } from '@/components/multiplayer/SideMark';
import { AppIcon } from '@/components/ui/AppIcon';
import { LogSign } from '@/components/ui/Log';

import type { IShotResult } from './TurnReadout';

import { useBattleSides } from '../battleSidesContext';
import scrollStyles from '../compactBattle/BattleScroll.module.css';
import { BattleScrollRim } from '../compactBattle/BattleScrollRim';
import { useBattleSurface } from '../compactBattle/BattleSurface';
import { shotRoll } from '../rollReadout';
import { ShotRoll } from '../ShotRoll';
import { lobbySideName } from '../sideLook';
import { shortDisplayName } from '../tabletop/labelNames';
import { weaponDisplayName } from '../weaponDisplayName';
import { ShotFacts } from './ShotFacts';
import { shotLocationCodes, type IAttackSummary } from './shotSummary';
import styles from './VolleyEdge.module.css';

interface IShotSummaryButtonProps {
  readonly result: IShotResult;
  readonly summary: IAttackSummary;
  readonly attacker?: string;
  readonly side?: GameSide;
  readonly target?: string;
  readonly position: React.ReactNode;
  readonly verdict: React.ReactNode;
  readonly reportId: string;
  readonly children: React.ReactNode;
}

/** The map number stays legible even when the chassis has to shrink. */
function ShotUnitName({
  id,
  name,
  shooter = false,
}: {
  readonly id: string;
  readonly name?: string;
  readonly shooter?: boolean;
}) {
  const labels = useBattleSurface()?.mapLabels;
  const tag = name ? labels?.get(id) : undefined;
  return (
    <>
      <span className={styles.unitName}>
        {tag?.base ??
          (name
            ? shortDisplayName(name, name)
            : shooter
              ? 'Unknown'
              : 'Target')}
      </span>
      {tag?.ordinal != null && (
        <span
          className={styles.ordinal}
          data-testid={shooter ? 'shot-shooter-number' : 'shot-target-number'}
        >
          {' '}
          {tag.ordinal}
        </span>
      )}
    </>
  );
}

/** The visible shot uses the same short names as the map. Its full report
 * describes the disclosure even while closed. */
export function ShotSummaryButton({
  result,
  summary,
  attacker,
  side,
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
  const sides = useBattleSides();
  const sideNames = useBattleSurface()?.finished?.sideNames;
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
          <strong className={styles.shooter} data-testid="shot-shooter">
            {side && (
              <span
                className="inline-flex shrink-0"
                role="img"
                aria-label={lobbySideName(side, sides, sideNames)}
              >
                <SideMark side={side} />
              </span>
            )}
            <ShotUnitName id={result.shot.attackerId} name={attacker} shooter />
          </strong>{' '}
          {position}{' '}
          {result.destroyed ? (
            <strong className={styles.loss}>
              <LogSign
                icon="destroyed"
                word="Target destroyed"
                title="Target destroyed"
              />
            </strong>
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
          <ShotUnitName id={result.shot.targetId} name={target} />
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
      {/* Reset the facts and their scroll marker together when paging. */}
      <div key={result.sequence} className={styles.reportSlot} hidden={!open}>
        {children}
        <BattleScrollRim className={scrollStyles.rim} />
        <div
          id={reportId}
          className={styles.description}
          data-testid="shot-description"
        >
          <ShotFacts
            weaponClipped={weaponClipped}
            result={result}
            summary={summary}
            attacker={attacker}
            target={target}
          />
        </div>
      </div>
    </>
  );
}
