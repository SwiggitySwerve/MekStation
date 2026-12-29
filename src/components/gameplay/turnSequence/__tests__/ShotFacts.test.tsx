import { render, screen } from '@testing-library/react';
import React from 'react';

import type { IAttackSummary } from '../shotSummary';
import type { IShotResult } from '../TurnReadout';

import { ShotFacts } from '../ShotFacts';
import { ShotOutcomeKind } from '../shotOutcome';

const result: IShotResult = {
  sequence: 1,
  shot: {
    attackerId: 'a',
    targetId: 'b',
    weaponId: 'mount',
    roll: 9,
    toHitNumber: 7,
    hit: true,
    attackerArc: 'rear',
  },
  outcome: { kind: ShotOutcomeKind.Hit, label: 'Hit', cover: [] },
};

const summary: IAttackSummary = {
  weapon: 'Improved LRM 15',
  action: 'Improved LRM 15 hit Atlas AS7-D',
  roll: ' (rolled 9, needed 7+)',
  detail: ': 5 to Left Arm, 2 to Head, +2 heat, rear arc',
  impact: '5 to Left Arm, 2 to Head, +2 heat',
  damage: 7,
};

function facts() {
  return screen
    .queryAllByRole('term')
    .map((term) => [term.textContent, term.nextElementSibling?.textContent]);
}

it('leads with impact and arc before the full weapon and unit names', () => {
  render(
    <ShotFacts
      result={result}
      summary={summary}
      attacker="BattleMaster BLR-1G"
      target="Atlas AS7-D"
    />,
  );
  expect(facts()).toEqual([
    ['Impact', '5 to Left Arm, 2 to Head, +2 heat'],
    ['Arc', 'Rear'],
    ['Weapon', 'Improved LRM 15'],
    ['Attacker', 'BattleMaster BLR-1G'],
    ['Target', 'Atlas AS7-D'],
  ]);
});

it.each([
  ['front', 'Front'],
  ['left', 'Left'],
  ['right', 'Right'],
] as const)(
  'labels the %s arc without repeating an unabbreviated weapon',
  (arc, label) => {
    render(
      <ShotFacts
        result={{ ...result, shot: { ...result.shot, attackerArc: arc } }}
        summary={{ ...summary, weapon: 'PPC', impact: undefined }}
      />,
    );
    expect(facts()).toEqual([['Arc', label]]);
  },
);

it('omits withheld names, arc and impact and never falls back to identifiers', () => {
  render(
    <ShotFacts
      result={{
        ...result,
        shot: { ...result.shot, attackerId: '', attackerArc: undefined },
      }}
      summary={{ ...summary, weapon: 'Unidentified shot', impact: undefined }}
    />,
  );
  expect(facts()).toEqual([]);
});

it('keeps cover strength changes but leaves an ordinary miss margin in the heading', () => {
  const show = (kind: ShotOutcomeKind, label: string, detail: string) => (
    <ShotFacts
      result={{
        ...result,
        shot: { ...result.shot, hit: false, attackerArc: undefined },
        outcome: { kind, detail, label, cover: [] },
      }}
      summary={{ ...summary, impact: undefined }}
    />
  );
  const { rerender } = render(
    show(ShotOutcomeKind.CoverAbsorbed, 'Stopped by cover', 'Building 40 → 35'),
  );
  expect(facts()).toEqual([
    ['Outcome', 'Stopped by cover'],
    ['Result', 'Building 40 → 35'],
    ['Weapon', 'Improved LRM 15'],
  ]);
  rerender(show(ShotOutcomeKind.Miss, 'Miss', 'Short by 2'));
  expect(facts()).toEqual([['Weapon', 'Improved LRM 15']]);
});
