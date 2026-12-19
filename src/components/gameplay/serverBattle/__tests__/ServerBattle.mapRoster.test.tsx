/**
 * The map receives the same disclosure decision with and without the live HUD.
 * @spec openspec/changes/immersive-mobile-battle/specs/tactical-map-interface/spec.md
 */
import { render, screen } from '@testing-library/react';

import {
  open,
  opponentId,
  playerId,
} from '@/lib/campaign/battle/__tests__/campaignBattleFixture';
import { GameSide, type IGameSession } from '@/types/gameplay';

import { mapEquipment } from '../../battleMiniatures/mapEquipment';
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
  'keeps hosted equipment for orders only with sequenced turns %s',
  (sequenced) => {
    render(
      <ServerBattle
        {...battle(sequenced)}
        mode="hosted"
        playerSide={GameSide.Player}
      />,
    );
    expect(!!screen.queryByTestId(/^(desktop|compact)-battle$/)).toBe(
      sequenced,
    );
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
      units: props.session.units,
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

function bothProfiles(session: IGameSession) {
  const { miniatureRoster } = mapEquipment(
    session,
    GameSide.Player,
    { [playerId]: [], [opponentId]: [] },
    {
      mode: 'campaign',
      tonnageByUnit: new Map([
        [playerId, 80],
        [opponentId, 20],
      ]),
    },
  );
  return miniatureRoster;
}

it('requires matching ownership even if a foreign profile gets as far as the map', () => {
  const { session } = battle(true);
  const miniatureRoster = bothProfiles(session);
  expect(miniatureRoster?.weapons).toEqual({ [playerId]: [] });
  expect(miniatureRoster?.solo?.playerIds).toEqual(new Set([playerId]));
  expect(miniatureRoster?.solo?.tonnageByUnit).toEqual(
    new Map([[playerId, 80]]),
  );
});

it('withholds both profiles when current and initial sides disagree', () => {
  const { session } = battle(true);
  const { currentState } = session;
  const units = {
    ...currentState.units,
    [playerId]: { ...currentState.units[playerId], side: GameSide.Opponent },
    [opponentId]: { ...currentState.units[opponentId], side: GameSide.Player },
  };
  const miniatureRoster = bothProfiles({
    ...session,
    currentState: { ...currentState, units },
  });
  expect(miniatureRoster?.weapons).toEqual({});
  expect(miniatureRoster?.solo?.playerIds).toEqual(new Set());
  expect(miniatureRoster?.solo?.tonnageByUnit).toEqual(new Map());
});

it('distinguishes an unknown campaign profile from a known unarmed one', () => {
  const { session } = battle(true);
  const { miniatureRoster } = mapEquipment(
    session,
    GameSide.Player,
    { [playerId]: [] },
    { mode: 'campaign', tonnageByUnit: new Map() },
  );
  expect(miniatureRoster?.weapons).toEqual({});
  expect(miniatureRoster?.solo?.playerIds).toEqual(new Set());
});

it('leaves local equipment available to the normal fog and visibility checks', () => {
  const { session } = battle(true);
  const weapons = { [playerId]: [], [opponentId]: [] };
  const { miniatureRoster } = mapEquipment(
    { ...session, config: { ...session.config, fogOfWar: true } },
    GameSide.Player,
    weapons,
    undefined,
  );
  expect(miniatureRoster?.fogOfWar).toBe(true);
  expect(miniatureRoster?.solo).toBeUndefined();
  expect(miniatureRoster?.weapons).toBe(weapons);
});
