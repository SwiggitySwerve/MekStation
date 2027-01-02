/** The map of a lobby on a board: who reads it, how often, and which one. */
import { act, fireEvent, render, screen } from '@testing-library/react';

import type { IImportedBoard } from '@/types/encounter';
import type { ILobbyUpdated } from '@/types/multiplayer/Protocol';

import { pictureOf } from '@/components/gameplay/battlefieldPicture.model';
import { defaultSeats } from '@/types/multiplayer/Lobby';
import { isAtHomeDoor } from '@/utils/browserPage';
import { savedValley } from '@/utils/gameplay/battlefield/__tests__/savedValley';
import { hashHexes } from '@/utils/gameplay/battlefield/origin';
import { createEncounterGrid } from '@/utils/gameplay/sessionTerrain';

import { LobbyPanel } from '../LobbyPanel';

jest.mock('@/utils/browserPage', () => ({
  ...jest.requireActual('@/utils/browserPage'),
  isAtHomeDoor: jest.fn(),
}));

const [ONE, TWO] = [773832, 773833].map((seed) => savedValley(seed, 8).board);

/** Answers wait here until a test gives them. */
let asked: {
  url: string;
  headers: Record<string, string>;
  answer: (board: IImportedBoard | null) => Promise<void>;
}[] = [];
let match = 0;
beforeEach(() => {
  asked = [];
  match += 1;
  jest.mocked(isAtHomeDoor).mockReturnValue(false);
  global.fetch = jest.fn(
    (url: string, init: RequestInit) =>
      new Promise((resolve) => {
        asked.push({
          url,
          headers: init.headers as Record<string, string>,
          answer: (board) =>
            act(async () => {
              resolve({
                ok: !!board,
                status: board ? 200 : 500,
                json: async () =>
                  board ? { meta: { config: { board } } } : { error: 'no' },
              } as Response);
              await new Promise((done) => setTimeout(done, 50));
            }),
        });
      }),
  ) as unknown as typeof fetch;
});

function lobby(
  board: IImportedBoard,
  me = 'guest',
  change: Partial<ILobbyUpdated> = {},
): React.ReactElement<React.ComponentProps<typeof LobbyPanel>> {
  const lobbyState: ILobbyUpdated = {
    kind: 'LobbyUpdated',
    matchId: `match-${match}`,
    ts: '2027-01-01T00:00:00.000Z',
    status: 'lobby',
    hostPlayerId: 'host',
    seats: defaultSeats('1v1').map((seat, index) => ({
      ...seat,
      occupant: {
        playerId: index ? 'guest' : 'host',
        displayName: index ? 'Gil' : 'Hana',
      },
    })),
    match: {
      mapRadius: board.radius,
      boardHash: hashHexes(board),
      goal: 'Destroy All Enemies',
      rules: [],
      units: {},
    } as ILobbyUpdated['match'],
    ...change,
  };
  return (
    <LobbyPanel
      lobbyState={lobbyState}
      myPlayerId={me}
      wireToken="wire"
      onIntent={jest.fn()}
      onLeave={jest.fn()}
    />
  );
}

const shownHexes = () =>
  screen.getAllByTestId(/^hex-/).map((hex) => hex.dataset.terrain);
const foughtHexes = (board: IImportedBoard) =>
  pictureOf(createEncounterGrid({ radius: board.radius, board })).hexes.map(
    ({ terrain }) => terrain,
  );

it.each(['host', 'guest'])(
  'reads the board once for the %s and draws the hexes fought on',
  async (me) => {
    const { rerender } = render(lobby(ONE, me));
    expect(screen.getByText('Drawing the map')).toBeVisible();
    expect(asked).toHaveLength(1);
    expect(asked[0]).toMatchObject({
      url: `/api/multiplayer/matches/match-${match}`,
      headers: { Authorization: 'Bearer wire' },
    });
    await asked[0].answer(ONE);
    expect(shownHexes()).toEqual(foughtHexes(ONE));
    expect(screen.getByText('South Start Row')).toBeInTheDocument();
    // Seats change; the map does not.
    for (const ready of [true, false])
      rerender(
        lobby(ONE, me, {
          seats: defaultSeats('1v1').map((seat, index) => ({
            ...seat,
            ready,
            occupant: {
              playerId: index ? 'guest' : 'host',
              displayName: 'Anna',
            },
          })),
        }),
      );
    expect(asked).toHaveLength(1);
  },
);

it('keeps the board for the visit', async () => {
  const first = render(lobby(ONE));
  await asked[0].answer(ONE);
  first.unmount();
  render(lobby(ONE));
  expect(shownHexes()).toEqual(foughtHexes(ONE));
  expect(asked).toHaveLength(1);
});

it('reads another map of the host once', async () => {
  const { rerender } = render(lobby(ONE));
  await asked[0].answer(ONE);
  rerender(lobby(TWO));
  expect(asked).toHaveLength(2);
  await asked[1].answer(TWO);
  expect(shownHexes()).toEqual(foughtHexes(TWO));
  expect(shownHexes()).not.toEqual(foughtHexes(ONE));
});

it.each([
  ['the older answer first', [0, 1]],
  ['the older answer last', [1, 0]],
] as const)('ends with the last of two maps, %s', async (_, order) => {
  const { rerender } = render(lobby(ONE));
  rerender(lobby(TWO));
  for (const index of order) await asked[index].answer([ONE, TWO][index]);
  expect(shownHexes()).toEqual(foughtHexes(TWO));
  expect(asked).toHaveLength(2);
});

it('never shows a board other than the one the lobby names', async () => {
  render(lobby(TWO));
  await asked[0].answer(ONE);
  expect(screen.queryAllByTestId(/^hex-/)).toHaveLength(0);
  expect(screen.getByText('The map could not be read.')).toBeVisible();
});

it('says when the read failed, and reads again on Try Again', async () => {
  render(lobby(ONE));
  await asked[0].answer(null);
  expect(screen.getByText('The map could not be read.')).toBeVisible();
  expect(asked).toHaveLength(1);
  fireEvent.click(screen.getByRole('button', { name: 'Try Again' }));
  expect(screen.getByText('Drawing the map')).toBeVisible();
  await asked[1].answer(ONE);
  expect(shownHexes()).toEqual(foughtHexes(ONE));
});

it('asks nothing for a player without a seat, until there is one', async () => {
  const { rerender } = render(lobby(ONE, 'stranger'));
  expect(screen.getByText('Take a seat to see the map.')).toBeVisible();
  expect(asked).toHaveLength(0);
  rerender(lobby(ONE, 'guest'));
  expect(asked).toHaveLength(1);
  await asked[0].answer(ONE);
  rerender(lobby(ONE, 'stranger'));
  expect(screen.queryAllByTestId(/^hex-/)).toHaveLength(0);
});

it('asks nothing through the home connection, which does not pass it on', () => {
  jest.mocked(isAtHomeDoor).mockReturnValue(true);
  render(lobby(ONE));
  expect(asked).toHaveLength(0);
  expect(
    screen.getByText('You see the map when the battle starts.'),
  ).toBeVisible();
});

it('draws nothing for a board from a server that names none', () => {
  const plain = lobby(ONE).props.lobbyState;
  render(
    lobby(ONE, 'guest', { match: { ...plain.match!, boardHash: undefined } }),
  );
  expect(screen.queryByText('Map')).toBeNull();
  expect(asked).toHaveLength(0);
});
