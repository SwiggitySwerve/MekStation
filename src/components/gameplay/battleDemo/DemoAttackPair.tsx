/** @spec openspec/changes/add-guided-battle-demo/specs/tactical-map-interface/spec.md */
import React from 'react';

import { AppIcon } from '@/components/ui/AppIcon';

import type { IDemoStep } from './types';

import styles from './DemoActionLine.module.css';
import { DemoCallsign } from './DemoCallsign';
import {
  demoMeleeLosses,
  DemoStepKind,
  type IDemoAttack,
  impactLabel,
  stepKind,
} from './demoInspectorModel';
import { StepIcon } from './DemoStepIcon';
import { DemoImpact } from './types';

interface IDemoAttackPairProps {
  readonly step: IDemoStep;
  readonly attack: IDemoAttack;
  readonly showLosses?: boolean;
  readonly timeline?: boolean;
}

/** Keep the acting unit first. The log can show a shot's outcome, but the
 * current-action heading must not reveal it ahead of the playback clock. */
export function DemoAttackPair({
  step,
  attack,
  showLosses = false,
  timeline = false,
}: IDemoAttackPairProps): React.ReactElement {
  const losses = showLosses ? demoMeleeLosses(step) : [];
  const verb = step.melee ? 'attacks' : step.shot ? 'fires at' : 'targets';
  function participant(id: string): React.ReactElement {
    const loss = losses.find((item) => item.unitId === id);
    return (
      <span
        data-combatant={id}
        className="inline-flex items-baseline gap-[3px] whitespace-nowrap"
      >
        <DemoCallsign step={step} id={id} />
        {loss && (
          <strong
            data-melee-loss=""
            className="text-tactical-warning text-[.85em] tabular-nums"
          >
            {' '}
            −{loss.amount}
            <span className="sr-only">
              {' '}
              armor{loss.self ? ' self damage' : ''}
            </span>
          </strong>
        )}
        {!timeline && id === attack.source && (
          <span className="sr-only"> {verb} </span>
        )}
      </span>
    );
  }
  return (
    <span data-attack-pair="" className={styles.pair}>
      {participant(attack.source)}
      <StepIcon
        kind={step.shot && !timeline ? DemoStepKind.Declare : stepKind(step)}
      />
      {participant(attack.target)}
    </span>
  );
}

/** The action is always public. Roll and outcome appear at the same frame as
 * the board. The details table supplies the outcome for a hit. */
export function DemoAttackFacts({
  step,
  attack,
  resolved,
  details = false,
}: {
  readonly step: IDemoStep;
  readonly attack: IDemoAttack;
  readonly resolved: boolean;
  readonly details?: boolean;
}): React.ReactElement {
  const { shot, review, declaration } = step;
  const { payload, impact } = shot ?? {};
  return (
    <span className="inline-flex flex-wrap items-center justify-center gap-x-[8px] gap-y-[2px] tabular-nums">
      {declaration && (
        <span title="Pending" className="inline-flex items-center">
          <AppIcon name="clock" size="control" />
          <span className="sr-only">Pending </span>
        </span>
      )}
      <span>{attack.action}</span>
      {payload && (
        <span className="inline-flex items-center gap-[3px] whitespace-nowrap">
          <StepIcon kind={DemoStepKind.Initiative} size="control" />
          {resolved ? (
            <span>
              <span className="sr-only">Rolled </span>
              {payload.roll} vs {payload.toHitNumber}+
            </span>
          ) : (
            <span>
              <span className="sr-only">Needs </span>
              {payload.toHitNumber}+
            </span>
          )}
        </span>
      )}
      {impact && resolved && (!details || impact === DemoImpact.Miss) && (
        <span className="inline-flex items-center gap-[3px] whitespace-nowrap">
          <StepIcon kind={stepKind(step)} size="control" />
          {impact === DemoImpact.Engine ? (
            <span>
              <abbr className="no-underline" title="Center torso">
                CT
              </abbr>{' '}
              destroyed
            </span>
          ) : (
            impactLabel(impact)
          )}
        </span>
      )}
      {review && details && (
        <span
          className="inline-flex items-center gap-[3px] whitespace-nowrap"
          title="Shot review"
        >
          <AppIcon name="list" size="control" />
          <span className="sr-only">Shot review </span>
          <span>
            {review.number}/{review.count}
          </span>
        </span>
      )}
    </span>
  );
}
