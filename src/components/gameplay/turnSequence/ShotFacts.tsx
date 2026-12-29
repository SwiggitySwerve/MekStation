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
  result: { shot, outcome },
  summary,
  weaponClipped,
  attacker,
  target,
}: IShotFactsProps): React.ReactElement {
  const facts = [
    ['Attacker', attacker],
    ['Target', target],
    [
      'Weapon',
      weaponClipped || weaponDisplayName(summary.weapon) !== summary.weapon
        ? summary.weapon
        : undefined,
    ],
    ['Impact', summary.impact],
    ['Arc', shot.attackerArc && titleCase(shot.attackerArc, ' ')],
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
