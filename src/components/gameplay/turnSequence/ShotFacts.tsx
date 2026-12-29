import React from 'react';

import type { IAttackSummary } from './shotSummary';
import type { IShotResult } from './TurnReadout';

import { ShotOutcomeKind } from './shotOutcome';

interface IShotFactsProps {
  readonly result: IShotResult;
  readonly summary: IAttackSummary;
  readonly attacker?: string;
  readonly target?: string;
}

export function ShotFacts({
  result: { shot, outcome },
  summary,
  attacker,
  target,
}: IShotFactsProps): React.ReactElement {
  const facts = [
    ['Attacker', attacker],
    ['Target', target],
    ['Weapon', summary.weapon],
    ['Impact', summary.impact],
    ['Arc', shot.attackerArc],
    // The heading already gives the margin for an ordinary miss.
    [
      'Result',
      outcome.kind === ShotOutcomeKind.Miss ? undefined : outcome.detail,
    ],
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
