/**
 * The map receives the same disclosure decision for sequenced and older battles.
 */
import { render, screen } from '@testing-library/react';

import {
  open,
  opponentId,
  playerId,
} from '@/lib/campaign/battle/__tests__/campaignBattleFixture';
import { GameSide } from '@/types/gameplay';

import { GameplayMapPanel } from '../../GameplayLayout.mapPanel';
import { ServerBattle } from '../ServerBattle';

jest.mock('../../GameplayLayout.mapPanel', () => ({
  ...jest.requireActual('../../GameplayLayout.mapPanel'),
  GameplayMapPanel: jest.fn(() => null),
}));

function board() {
  const calls = jest.mocked(GameplayMapPanel).mock.calls;
  expect(calls.length).toBeGreaterThan(0);
  return calls[calls.length - 1][0];
}

function battle(sequencedTurns: boolean) {
  const { session, deployment } = open({ sequencedTurns, damaged: false });
  // A stale profile from the other seat must never authorize an order or model.
  const playerAdapted = [
    ...deployment.playerAdapted,
    ...deployment.opponentAdapted,
  ];
  return {
    session,
    playerAdapted,
    activeUnitId: null,
    gate: { available: true } as const,
    details: null,
    onOrder: jest.fn(),
  };
}

beforeEach(() => jest.mocked(GameplayMapPanel).mockClear());

it.each([true, false])(
  'keeps hosted equipment for orders only, in the one screen, with sequenced turns %s',
  (sequenced) => {
    render(
      <ServerBattle
        {...battle(sequenced)}
        mode="hosted"
        playerSide={GameSide.Player}
      />,
    );
    expect(screen.queryByTestId(/^(desktop|compact)-battle$/)).not.toBeNull();
    expect(Object.keys(board().unitWeapons)).toEqual([playerId]);
    expect(board().unitWeapons[playerId].length).toBeGreaterThan(0);
    expect(board().miniatureRoster).toBeNull();
  },
);

it('drops the previous seat from both campaign rosters on a same-session handoff', () => {
  const props = battle(true);
  const seat = (side: GameSide) => (
    <ServerBattle {...props} mode="campaign" playerSide={side} />
  );
  const { rerender } = render(seat(GameSide.Player));
  function checkSeat(side: GameSide, own: string) {
    const map = board();
    expect(Object.keys(map.unitWeapons)).toEqual([own]);
    expect(map.unitWeapons[own].length).toBeGreaterThan(0);
    expect(map.miniatureRoster).toEqual({
      // The map names contract units by their design once the catalog answers.
      units: props.session.units.map((unit) =>
        expect.objectContaining({
          ...unit,
          name: expect.stringContaining(unit.name),
        }),
      ),
      playerSide: side,
      fogOfWar: false,
      weapons: map.unitWeapons,
      solo: {
        playerIds: new Set([own]),
        tonnageByUnit: new Map([
          [own, props.playerAdapted.find((u) => u.id === own)?.tonnage],
        ]),
      },
    });
  }
  checkSeat(GameSide.Player, playerId);
  rerender(seat(GameSide.Opponent));
  checkSeat(GameSide.Opponent, opponentId);
});
