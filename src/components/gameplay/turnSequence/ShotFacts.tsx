import React from 'react';

import { titleCase } from '@/utils/gameplay/ammoFeedOrder';

import type { IAttackSummary } from './shotSummary';
import type { IShotResult } from './TurnReadout';

import { weaponDisplayName } from '../weaponDisplayName';
import { ShotOutcomeKind } from './shotOutcome';

interface IShotFactsProps {
  readonly result: IShotResult;
  readonly summary: IAttackSummary;
  readonly weaponClipped?: boolean;
  readonly attacker?: string;
  readonly target?: string;
}

export function ShotFacts({
  result: { shot, outcome, destroyed },
  summary,
  weaponClipped,
  attacker,
  target,
}: IShotFactsProps): React.ReactElement {
  // The shortest review has room for two rows below the shot reading.
  const facts = [
    ['Impact', summary.impact],
    ['Arc', shot.attackerArc && titleCase(shot.attackerArc, ' ')],
    [
      'Outcome',
      destroyed
        ? 'Destroyed'
        : outcome.kind === ShotOutcomeKind.CoverAbsorbed
          ? outcome.label
          : undefined,
    ],
    // The heading already gives the margin for an ordinary miss.
    [
      'Result',
      outcome.kind === ShotOutcomeKind.Miss ? undefined : outcome.detail,
    ],
    [
      'Weapon',
      weaponClipped || weaponDisplayName(summary.weapon) !== summary.weapon
        ? summary.weapon
        : undefined,
    ],
    ['Attacker', attacker],
    ['Target', target],
  ];
  return (
    <dl data-shot-facts="">
      {facts.map(([label, value]) =>
        value ? (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ) : null,
      )}
    </dl>
  );
}
