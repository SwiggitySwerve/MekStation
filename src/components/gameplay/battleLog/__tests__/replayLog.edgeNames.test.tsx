/** The log names an edge by where it lies as the recorded board opens. */
import { render } from '@testing-library/react';

import { GameEventType, GameSide } from '@/types/gameplay';

import { BattleLogRow } from '../BattleLogRow';
import { replayLog } from '../replayLogRows';
import { event } from './battleLog.test-helpers';

const T = GameEventType;

/** What the last row says of an event on a board of this size. */
function told(config: object, type: GameEventType, payload: object): string {
  const opening = event(0, T.GameCreated, {
    config,
    units: [
      { id: 'p1', name: 'Atlas AS7-D', side: GameSide.Player },
      { id: 'o1', name: 'Locust LCT-1V', side: GameSide.Opponent },
    ],
  });
  const row = replayLog([opening, event(1, type, payload)])
    .at(-1)!
    .rows.at(-1)!;
  return render(<BattleLogRow row={row} showRoll />).container.textContent!;
}

const unit = { unitId: 'p1' };
const ROWS: readonly [GameEventType, object, RegExp, RegExp][] = [
  [T.WithdrawalDeclared, { ...unit, edge: 'south' }, /west/, /south/],
  [T.RetreatTriggered, { ...unit, edge: 'north' }, /east/, /north/],
  [
    T.UnitRetreated,
    { ...unit, retreatEdge: 'south' },
    /by the west edge/,
    /by the south edge/,
  ],
  [
    T.UnitRetreated,
    { ...unit, retreatEdge: 'east', capturedBy: 'o1' },
    /over the south edge/,
    /over the east edge/,
  ],
];

it.each(ROWS)('words %s %j', (type, payload, long, hexagon) => {
  expect(told({ mapRadius: 19, mapHalfWidth: 11 }, type, payload)).toMatch(
    long,
  );
  expect(told({ mapRadius: 8 }, type, payload)).toMatch(hexagon);
  // A fragment of a recording does not say its board.
  expect(told({}, type, payload)).toMatch(hexagon);
});

it('names no edge that the record leaves out', () => {
  const config = { mapRadius: 19, mapHalfWidth: 11 };
  expect(told(config, T.UnitRetreated, unit)).not.toMatch(
    /north|east|south|west|undefined/,
  );
});
