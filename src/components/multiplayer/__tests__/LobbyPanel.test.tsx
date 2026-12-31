/** The hosted lobby: the one line, the next step, the seats and the ways out. */
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import React from 'react';

import type { IMatchSeat } from '@/types/multiplayer/Lobby';
import type { ILobbyUpdated } from '@/types/multiplayer/Protocol';

import { reassignSeat } from '@/lib/multiplayer/server/lobby/lobbyStateMachine';
import { TerrainPreset } from '@/types/encounter';
import { defaultSeats } from '@/types/multiplayer/Lobby';
import { createEncounterGrid } from '@/utils/gameplay/sessionTerrain';

import { LobbyMenu } from '../LobbyMenu';
import { LobbyPanel } from '../LobbyPanel';
import { RoomCode } from '../RoomCode';

/** A 2v2 lobby: the host and a guest seated, one computer seat, one empty. */
const seats: IMatchSeat[] = defaultSeats('2v2').map((seat) => {
  if (seat.slotId === 'alpha-1')
    return { ...seat, occupant: { playerId: 'host', displayName: 'Hana' } };
  if (seat.slotId === 'bravo-1')
    return { ...seat, occupant: { playerId: 'guest', displayName: 'Gil' } };
  if (seat.slotId === 'bravo-2') return { ...seat, kind: 'ai', ready: true };
  return seat;
});

/** A 1v1 lobby with the two seats changed as given. */
function duel(
  alpha: Partial<IMatchSeat>,
  bravo: Partial<IMatchSeat> = {},
): IMatchSeat[] {
  const [first, second] = defaultSeats('1v1');
  return [
    {
      ...first,
      occupant: { playerId: 'host', displayName: 'Hana' },
      ...alpha,
    },
    { ...second, ...bravo },
  ];
}

const guest = { playerId: 'guest', displayName: 'Gil' };

function renderLobby(
  myPlayerId: string,
  lobbySeats = seats,
  match?: ILobbyUpdated['match'],
  disconnectedSlots?: ILobbyUpdated['disconnectedSlots'],
  sharing?: React.ReactNode,
  pendingRequest = false,
  offline = false,
) {
  const onIntent = jest.fn();
  const onLeave = jest.fn();
  const lobbyState: ILobbyUpdated = {
    kind: 'LobbyUpdated',
    matchId: 'match-1',
    ts: '2026-12-23T00:00:00.000Z',
    status: 'lobby',
    hostPlayerId: 'host',
    seats: lobbySeats,
    match,
    disconnectedSlots,
  };
  render(
    <LobbyPanel
      lobbyState={lobbyState}
      myPlayerId={myPlayerId}
      onIntent={onIntent}
      onLeave={onLeave}
      sharing={sharing}
      pendingRequest={pendingRequest}
      offline={offline}
    />,
  );
  return { onIntent, onLeave };
}

it.each([
  ['one side', ['bravo-1', 'bravo-2'], true],
  ['several sides', ['bravo-1', 'alpha-1'], false],
  ['no side', [], false],
] as const)(
  'shows the lobby from a computer holding %s',
  (_, slots, seated) => {
    const local = new Set<string>(slots);
    // Bravo first exposes an accidental choice of the first local seat.
    renderLobby(
      'guest',
      [...defaultSeats('2v2')]
        .reverse()
        .map((seat) =>
          local.has(seat.slotId) ? { ...seat, occupant: guest } : seat,
        ),
    );
    const mark = (name: string) =>
      screen.getByRole('heading', { name }).firstChild;
    expect(mark(seated ? 'Bravo' : 'Alpha')).toHaveClass(
      'bg-tactical-allied',
      'rounded-full',
    );
    expect(mark(seated ? 'Alpha' : 'Bravo')).toHaveClass(
      'bg-tactical-opposing',
      'rotate-45',
    );
  },
);

it.each([false, true])(
  'puts a pending request before setup and keeps the host controls available (ready %s)',
  (ready) => {
    renderLobby(
      'host',
      duel({ ready }, { occupant: guest, ready: true }),
      undefined,
      undefined,
      <span>Join Request</span>,
      true,
    );
    expect(screen.getByText('Join Request')).toAppearBefore(
      screen.getByText('Battle Setup'),
    );
    const action = screen.getByRole('button', {
      name: ready ? 'Launch Match' : 'Ready',
    });
    expect(action).toBeEnabled();
    expect(action).not.toHaveClass('bg-accent');
  },
);

describe('a match with hidden information', () => {
  const hidden = {
    mapRadius: 8,
    goal: 'Destroy All',
    rules: [],
    units: {},
    hiddenInformation: true as const,
  };
  const ready = duel(
    { kind: 'ai', occupant: null, ready: true },
    { occupant: guest, ready: true },
  );

  it('explains a blocked custom objective beside Launch Match', () => {
    const launchRefusal =
      'A custom objective needs a player on each side to agree. Remove AI to invite an opponent, or leave your seat to become game master.';
    const { onIntent } = renderLobby(
      'host',
      duel({ ready: true }, { kind: 'ai', ready: true }),
      {
        ...hidden,
        goal: 'Custom Objective',
        roles: { reveals: [], goesBack: [], launchRefusal },
      },
    );
    const launch = screen.getByRole('button', { name: 'Launch Match' });
    expect(launch).toBeDisabled();
    expect(launch).toHaveAccessibleDescription(launchRefusal);
    fireEvent.click(launch);
    expect(onIntent).not.toHaveBeenCalled();
    const actions = screen.getByTestId('lobby-actions');
    expect(actions).toHaveTextContent(/leave your seat to become game master/i);
    fireEvent.click(within(actions).getByRole('button', { name: 'Remove AI' }));
    expect(onIntent).toHaveBeenCalledWith({
      kind: 'SetHumanSlot',
      slotId: 'bravo-1',
    });
  });

  it('opens an opposing AI seat even when the first AI is a teammate', async () => {
    const { onIntent } = renderLobby(
      'host',
      seats.map((seat) =>
        seat.slotId === 'alpha-1'
          ? seat
          : { ...seat, occupant: null, kind: 'ai', ready: true },
      ),
      {
        ...hidden,
        goal: 'Custom Objective',
        choosesUnits: true,
        roles: {
          reveals: [],
          goesBack: [],
          launchRefusal:
            'A custom objective needs a player on each side to agree. Remove AI to invite an opponent, or leave your seat to become game master.',
        },
      },
    );
    expect(screen.getByRole('button', { name: /Choose Unit/ })).not.toHaveClass(
      'bg-accent',
    );
    const remove = await screen.findByRole('button', { name: /Remove AI/ });
    expect(remove).toHaveClass('bg-accent');
    fireEvent.click(remove);
    expect(onIntent).toHaveBeenCalledWith({
      kind: 'SetHumanSlot',
      slotId: 'bravo-1',
    });
  });

  it('tells a host with a seat how to run the battle instead', () => {
    renderLobby('host', duel({}), hidden);
    expect(screen.getByText(/leave your seat/)).toBeInTheDocument();
  });

  it('tells a host without a seat that they run the battle', () => {
    renderLobby('host', ready, { ...hidden, unitsPerPlayer: 2 });
    expect(screen.getByText(/Up to 2 Units per Player/)).toBeInTheDocument();
    expect(
      screen.getByText(/can reveal units to any side/),
    ).toBeInTheDocument();
    expect(screen.queryByText(/leave your seat/)).not.toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent(
      'Everybody is ready. You run the battle as game master.',
    );
    expect(screen.getByRole('button', { name: 'Launch Match' })).toBeEnabled();
  });

  it('says nothing of it to a guest, or in an open match', () => {
    renderLobby('guest', ready, hidden);
    expect(screen.queryByText(/game master/)).not.toBeInTheDocument();
    renderLobby('host', duel({}));
    expect(screen.queryByText(/game master/)).not.toBeInTheDocument();
  });
});

describe('who does what', () => {
  const hana = { playerId: 'host', displayName: 'Hana' };
  const match = { mapRadius: 8, goal: 'Destroy All', rules: [], units: {} };
  const said = () =>
    within(screen.getByTestId('match-roles'))
      .getAllByRole('definition')
      .map((entry) =>
        entry.children.length
          ? Array.from(entry.children, (line) => line.textContent)
          : entry.textContent,
      );

  it.each([
    ['rules', 'The rules decide the result.'],
    ['host', 'The host can decide the custom result.'],
    ['agreement', 'Both sides must agree on a custom result.'],
  ] as const)(
    'leads the returning guest with Ready and keeps %s authority and visibility',
    (result, authority) => {
      const { onIntent } = renderLobby('guest', duel({}, { occupant: guest }), {
        ...match,
        roles: { reveals: [], goesBack: [hana], result },
      });
      const ready = screen.getByRole('button', { name: 'Ready' });
      expect(ready).toHaveAccessibleDescription(
        'Press Ready. Waiting for Hana. ' + authority,
      );
      expect(screen.getByRole('status')).toHaveTextContent(
        /^Press Ready\. Waiting for Hana\.$/,
      );
      const setup = within(screen.getByTestId('match-setup'));
      expect(setup.getByText(authority)).toBeVisible();
      expect(setup.getByText(match.goal).nextElementSibling).toBe(
        setup.getByText(authority),
      );
      expect(screen.getByTestId('lobby-actions')).not.toHaveTextContent(
        authority,
      );
      expect(
        within(screen.getByTestId('match-roles')).getByText('No Hidden Units'),
      ).toBeVisible();
      fireEvent.click(ready);
      expect(onIntent).toHaveBeenCalledWith({
        kind: 'SetReady',
        slotId: 'bravo-1',
        ready: true,
      });
    },
  );

  it('omits the next step and result authority while offline', () => {
    renderLobby(
      'guest',
      duel({}, { occupant: guest }),
      {
        ...match,
        roles: { reveals: [], goesBack: [hana], result: 'rules' },
      },
      undefined,
      undefined,
      false,
      true,
    );
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
    expect(screen.queryByText('The rules decide the result.')).toBeNull();
    expect(
      screen.getByRole('button', { name: 'Ready' }),
    ).not.toHaveAccessibleDescription();
  });

  it('keeps the roles and setup together before the network controls', () => {
    renderLobby(
      'host',
      seats,
      {
        ...match,
        roles: { reveals: [], goesBack: [hana], result: 'rules' },
      },
      undefined,
      <div>Home Network</div>,
    );
    const heading = screen.getByRole('heading', {
      name: 'Battle Setup and Roles',
    });
    expect(heading.nextElementSibling).toBe(screen.getByTestId('match-setup'));
    expect(
      screen
        .getByTestId('match-roles')
        .compareDocumentPosition(screen.getByText('Home Network')),
    ).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  });

  it('fits a lone launch action beside readiness on phones without omitting either seat or sharing', () => {
    const { onIntent } = renderLobby(
      'host',
      duel(
        { occupant: null, kind: 'ai', ready: true },
        { occupant: guest, ready: true },
      ),
      {
        ...match,
        hiddenInformation: true,
        roles: {
          reveals: [hana],
          goesBack: [hana],
          onlyCopyOn: hana,
          result: 'rules',
        },
      },
      undefined,
      <div>Home Network</div>,
    );
    const actions = within(screen.getByTestId('lobby-actions'));
    const launch = actions.getByRole('button', { name: 'Launch Match' });
    expect(actions.getAllByRole('button')).toEqual([launch]);
    expect(launch).toHaveAccessibleDescription(
      /The rules decide the result.*Everybody is ready/,
    );
    // A full-width button forces a second sticky row over Alpha at 390 px.
    expect(launch.parentElement).not.toHaveClass('w-full');
    expect(launch.parentElement).toHaveClass('shrink-0');
    expect(screen.getByText('Home Network')).toBeVisible();
    for (const side of ['Alpha', 'Bravo']) {
      const seat = within(screen.getByRole('region', { name: side }));
      expect(seat.getByText('Ready')).toBeVisible();
      expect(
        seat.getByRole('button', { name: `Manage ${side} Seat` }),
      ).toBeEnabled();
    }
    expect(said()[3]).toEqual(['AI · 1 Unit', 'Gil · 1 Unit']);
    fireEvent.click(launch);
    expect(onIntent).toHaveBeenCalledWith({ kind: 'LaunchMatch' });
  });

  it('names the app as the referee when nobody leads', () => {
    renderLobby('guest', duel({}, { occupant: guest }), {
      ...match,
      hiddenInformation: true,
      roles: { reveals: [], goesBack: [], secrets: { computerOf: hana } },
    });
    expect(said()).toEqual([
      'The App',
      'Only the Rules',
      'Nobody',
      ['Hana · 1 Unit', 'Gil · 1 Unit'],
    ]);
    expect(
      screen.getByText('Secrets are stored on Hana’s computer until the end.'),
    ).toBeInTheDocument();
  });

  it('puts each commander on a separate line and explains the natural result at launch', () => {
    renderLobby(
      'host',
      duel({ ready: true }, { occupant: guest, ready: true }),
      {
        ...match,
        roles: { reveals: [], goesBack: [hana], result: 'rules' },
      },
    );
    const roles = within(screen.getByTestId('match-roles'));
    expect(roles.getByText('Can Rewind')).toBeVisible();
    expect(roles.getByText('Hana · 1 Unit')).toBeVisible();
    expect(roles.getByText('Gil · 1 Unit')).toBeVisible();
    expect(screen.getByTestId('match-setup')).toHaveTextContent(
      'The rules decide the result.',
    );
  });

  it.each([true, false])(
    'a playing host needs agreement on a custom result (hidden %s)',
    (hidden) => {
      renderLobby(
        'host',
        duel({ ready: true }, { occupant: guest, ready: true }),
        {
          ...match,
          goal: 'Custom Objective · 5\u00a0Turns',
          hiddenInformation: hidden ? true : undefined,
          roles: {
            reveals: [],
            goesBack: hidden ? [] : [hana],
            result: 'agreement',
          },
        },
      );
      expect(screen.getByTestId('match-setup')).toHaveTextContent(
        'Both sides must agree on a custom result.',
      );
    },
  );

  it('distinguishes the neutral host from a playing host', () => {
    renderLobby(
      'host',
      duel(
        { occupant: null, kind: 'ai', ready: true },
        { occupant: guest, ready: true },
      ),
      {
        ...match,
        goal: 'Custom Objective',
        hiddenInformation: true,
        roles: { reveals: [hana], goesBack: [hana], result: 'host' },
      },
    );
    expect(screen.getByTestId('match-roles')).toHaveTextContent(
      'You are the game master.',
    );
    expect(screen.getByTestId('match-setup')).toHaveTextContent(
      'You can decide the custom result.',
    );
  });

  it('identifies the host who can rule against AI in an open match', () => {
    renderLobby('host', duel({ ready: true }, { kind: 'ai', ready: true }), {
      ...match,
      goal: 'Custom Objective',
      roles: { reveals: [], goesBack: [hana], result: 'host' },
    });
    expect(screen.getByTestId('match-setup')).toHaveTextContent(
      'You can decide the custom result.',
    );
  });

  it('does not infer authority from a title sent by an older server', () => {
    renderLobby(
      'host',
      duel({ ready: true }, { occupant: guest, ready: true }),
      {
        ...match,
        goal: 'Custom Objective',
        roles: { reveals: [], goesBack: [hana] },
      },
    );
    expect(screen.getByTestId('match-setup')).not.toHaveTextContent(/result/i);
    expect(screen.getByRole('status')).toHaveTextContent(
      /^Everybody is ready\.$/,
    );
  });

  it('counts both seats at a shared computer', () => {
    renderLobby('host', duel({}, { occupant: hana }), {
      ...match,
      roles: { reveals: [], goesBack: [hana] },
    });
    expect(said()[3]).toEqual(['Hana · 2 Units']);
  });

  it('names the game master', () => {
    const seatless = duel({ occupant: null, kind: 'ai' }, { occupant: guest });
    renderLobby('guest', seatless, {
      ...match,
      hiddenInformation: true,
      roles: { reveals: [hana], goesBack: [hana], onlyCopyOn: hana },
    });
    expect(said().slice(0, 3)).toEqual([
      'Hana runs the battle.',
      'The Rules and Hana',
      'Hana',
    ]);
    expect(screen.getByText(/battle exists only on Hana/)).toBeInTheDocument();
    expect(screen.queryByText(/computer until/)).not.toBeInTheDocument();
  });

  it('names the host who plays an open battle, and how many units each has', () => {
    renderLobby('guest', duel({}, { occupant: guest }), {
      ...match,
      unitsPerPlayer: 2,
      roles: { reveals: [], goesBack: [hana] },
    });
    expect(said()).toEqual([
      'Hana',
      'No Hidden Units',
      'Hana',
      ['Hana · 1 Unit', 'Gil · 1 Unit', 'Up to 2 Units per Player'],
    ]);
  });

  it('warns when the battle exists on one computer alone', () => {
    renderLobby('host', duel({}, { occupant: guest }), {
      ...match,
      hiddenInformation: true,
      roles: {
        reveals: [],
        goesBack: [],
        secrets: { computerOf: hana },
        onlyCopyOn: hana,
      },
    });
    expect(screen.getByTestId('match-roles')).toHaveTextContent(
      'The battle and its secrets exist only on Hana’s computer. If it fails, the battle is lost.',
    );
    expect(screen.queryByText(/Secrets are stored/)).not.toBeInTheDocument();
  });

  it('says nothing where the server says nothing', () => {
    renderLobby('host', duel({}), match);
    expect(screen.queryByTestId('match-roles')).not.toBeInTheDocument();
  });
});

it('readies and leaves every seat of a host whose friends sit beside them', () => {
  const { onIntent } = renderLobby(
    'host',
    duel({}, { occupant: { playerId: 'host', displayName: 'Hana' } }),
  );
  fireEvent.click(screen.getByRole('button', { name: 'Ready' }));
  fireEvent.click(screen.getByRole('button', { name: 'Leave Seats' }));
  expect(onIntent.mock.calls.map(([intent]) => intent)).toEqual([
    { kind: 'SetReady', slotId: 'alpha-1', ready: true },
    { kind: 'SetReady', slotId: 'bravo-1', ready: true },
    { kind: 'LeaveSeat', slotId: 'alpha-1' },
    { kind: 'LeaveSeat', slotId: 'bravo-1' },
  ]);
});

const openMenu = (seat: string): HTMLElement => {
  fireEvent.click(screen.getByRole('button', { name: `Manage ${seat}` }));
  return screen.getByRole('menu');
};

const labels = (menu: HTMLElement): (string | null)[] =>
  within(menu)
    .getAllByRole('menuitem')
    .map((item) => item.textContent);

const ready = { ready: true };
const status = (): HTMLElement => screen.getByRole('status');

describe('a player who gave no name', () => {
  const unnamed = { playerId: 'pid_7Qx', displayName: 'pid_7Qx' };

  it('is called Player on the seat, never by the id', () => {
    renderLobby('host', duel({ ready: true }, { occupant: unnamed }));
    expect(screen.getByText('Player')).toBeInTheDocument();
    expect(status()).toHaveTextContent(/^Waiting for Player to get ready\.$/);
    expect(document.body).not.toHaveTextContent('pid_7Qx');
  });

  it('is called Player as the host a guest waits for', () => {
    renderLobby(
      'guest',
      duel({ occupant: unnamed, ...ready }, { occupant: guest, ...ready }),
    );
    expect(document.body).not.toHaveTextContent('pid_7Qx');
  });
});

describe('the one line beside the buttons', () => {
  it('tells the host what to do', () => {
    renderLobby('host', duel({}));
    expect(status()).toHaveTextContent(/^Press Ready and fill Bravo\.$/);
  });

  it('keeps a long player name in the Ready prompt', () => {
    const displayName = 'Alexandria'.repeat(4);
    const host = { playerId: 'host', displayName };
    renderLobby('guest', duel({ occupant: host }, { occupant: guest }));
    expect(status()).toHaveTextContent(
      `Press Ready. Waiting for ${displayName}.`,
    );
    expect(status()).toHaveClass('[overflow-wrap:anywhere]');
  });

  it('names everybody who is not ready', () => {
    const taken = [guest, { playerId: 'mika', displayName: 'Mika' }];
    renderLobby(
      'host',
      defaultSeats('2v2').map((seat, i) => ({
        ...seat,
        occupant: taken[i] ?? null,
      })),
    );
    expect(status()).toHaveTextContent(
      /^Fill the open seats\. Waiting for Gil and Mika to get ready\.$/,
    );
  });

  it('names the one open seat of a side with several', () => {
    renderLobby('guest');
    expect(status()).toHaveTextContent(
      /^Press Ready\. Waiting for Hana and 1 open seat\.$/,
    );
  });

  it('tells a ready guest who launches, without a launch button', () => {
    renderLobby('guest', duel(ready, { occupant: guest, ...ready }));
    expect(status()).toHaveTextContent(/^Waiting for Hana to launch\.$/);
    expect(screen.queryByRole('button', { name: 'Launch Match' })).toBeNull();
  });

  it('does not call a lobby of computers ready', () => {
    const computer = { kind: 'ai' as const, occupant: null, ...ready };
    renderLobby('host', duel(computer, computer));
    expect(status()).toHaveTextContent('At least one player must take part.');
    expect(screen.getByRole('button', { name: 'Launch Match' })).toBeDisabled();
  });
});

describe('the match everybody is about to play', () => {
  const match = {
    mapRadius: 8,
    goal: 'Destroy All · 20\u00a0Turns',
    rules: ['Use Design Quirks: Off'],
    units: { 'alpha-1': ['Atlas AS7-D'], 'alpha-2': ['Locust LCT-1V'] },
  };
  const setup = () =>
    within(screen.getByTestId('match-setup'))
      .getAllByRole('listitem')
      .map((fact) => fact.textContent);

  it.each(['host', 'guest'])('is the same for the %s', (player) => {
    renderLobby(player, seats, match);
    // Each item can wrap onto a new line without a trailing separator.
    expect(setup()).toEqual([
      '2 vs 2',
      '3 of 4 Seats Filled',
      'Map Radius 8 Hexes',
      match.goal,
      ...match.rules,
    ]);
    const open = document.querySelector('[data-slot-id="alpha-2"]');
    expect(open).toHaveTextContent('Locust LCT-1V');
    expect(open).not.toHaveTextContent('Atlas');
  });

  it.each(['host', 'guest'])('shows its map to the %s', (player) => {
    const ground = { terrain: TerrainPreset.HeavyWoods, mapNumber: 7 };
    renderLobby(player, seats, { ...match, ...ground });
    const shown = screen
      .getAllByTestId(/^hex-/)
      .map((hex) => hex.dataset.terrain);
    const fought = createEncounterGrid({ radius: 8, ...ground });
    expect(shown).toEqual(
      Array.from(fought.hexes.values(), ({ terrain }) => terrain),
    );
    // Only the setup page draws another one.
    expect(screen.queryByRole('button', { name: 'New Map' })).toBeNull();
  });

  it('marks the start rows of its map by compass', () => {
    renderLobby('guest', seats, {
      ...match,
      terrain: TerrainPreset.HeavyWoods,
      hiddenInformation: true,
    });
    const rows = screen
      .getAllByTestId('start-mark-player')
      .map((mark) => mark.dataset.row);
    // Hidden information starts the sides one hex in from the edge.
    expect(new Set(rows)).toEqual(new Set(['7']));
    expect(screen.getByText('South Start Row')).toBeInTheDocument();
    expect(screen.getByText('North Start Row')).toBeInTheDocument();
  });

  it('marks no start rows where more than two sides start', () => {
    renderLobby('host', defaultSeats('ffa-4'), {
      ...match,
      terrain: TerrainPreset.HeavyWoods,
    });
    expect(screen.getAllByTestId(/^hex-/).length).toBeGreaterThan(0);
    expect(screen.queryAllByTestId(/^start-mark-/)).toHaveLength(0);
  });

  it('shows open ground only where a convoy has a road on it', () => {
    renderLobby('guest', seats, match);
    expect(screen.queryAllByTestId(/^hex-/)).toHaveLength(0);
    renderLobby('guest', seats, {
      ...match,
      mission: { kind: 'convoy', attacker: 'player' },
    });
    expect(screen.getByText('Road')).toBeInTheDocument();
  });

  it('counts the seats of a match that tells no more', () => {
    renderLobby('host');
    expect(setup()).toEqual(['2 vs 2', '3 of 4 Seats Filled']);
  });

  it('says that a free-for-all is everyone alone', () => {
    renderLobby('host', defaultSeats('ffa-4'));
    expect(setup()[0]).toBe('1 vs 1 vs 1 vs 1');
  });
});

describe('the next step', () => {
  it('is Ready until the host is ready, then waits for the others', () => {
    const { onIntent } = renderLobby('host', duel({}));
    expect(screen.getByRole('button', { name: 'Launch Match' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Ready' }));
    expect(onIntent).toHaveBeenCalledWith({
      kind: 'SetReady',
      slotId: 'alpha-1',
      ready: true,
    });
  });

  it('can be taken back', () => {
    const { onIntent } = renderLobby('host', duel(ready));
    fireEvent.click(screen.getByRole('button', { name: 'Cancel Ready' }));
    expect(onIntent).toHaveBeenCalledWith({
      kind: 'SetReady',
      slotId: 'alpha-1',
      ready: false,
    });
  });

  it('waits for a ready player who lost the connection', () => {
    const { onIntent } = renderLobby(
      'host',
      duel({ ready: true }, { occupant: guest, ready: true }),
      undefined,
      ['bravo-1'],
    );
    expect(screen.getByText('Disconnected')).toBeVisible();
    // One state per seat: Gil's Ready counts again once they are back.
    expect(screen.getAllByText('Ready')).toHaveLength(1);
    expect(status()).toHaveTextContent(
      /^Gil is disconnected\. Wait or free the seat\.$/,
    );
    const launch = screen.getByRole('button', { name: 'Launch Match' });
    expect(launch).toBeDisabled();
    fireEvent.click(launch);
    expect(onIntent).not.toHaveBeenCalled();
    // One order, so the server decides it by who is connected at that moment.
    fireEvent.click(screen.getByRole('button', { name: 'Free Bravo Seat' }));
    expect(onIntent.mock.calls).toEqual([
      [{ kind: 'SetHumanSlot', slotId: 'bravo-1' }],
    ]);
  });

  it('offers no Free Seat for a player who is connected', () => {
    renderLobby('host', duel({ ready: true }, { occupant: guest }));
    expect(screen.queryByRole('button', { name: /^Free/ })).toBeNull();
  });

  it('does not ask a player who is gone to get ready', () => {
    renderLobby('host', duel({ ready: true }, { occupant: guest }), undefined, [
      'bravo-1',
    ]);
    expect(status()).toHaveTextContent(
      /^Gil is disconnected\. Wait or free the seat\.$/,
    );
    expect(screen.queryByText(/get ready/)).toBeNull();
  });

  it('tells a guest who is gone, without the host’s choice', () => {
    renderLobby(
      'guest',
      duel({ ready: true }, { occupant: guest, ready: true }),
      undefined,
      ['alpha-1'],
    );
    expect(status()).toHaveTextContent(/is disconnected\.$/);
    expect(status()).not.toHaveTextContent(/free the seat/);
    expect(screen.queryByRole('button', { name: /^Free/ })).toBeNull();
  });

  it('launches once everybody is ready', () => {
    const { onIntent } = renderLobby(
      'host',
      duel(ready, { occupant: guest, ...ready }),
    );
    expect(status()).toHaveTextContent('Everybody is ready.');
    fireEvent.click(screen.getByRole('button', { name: 'Launch Match' }));
    expect(onIntent).toHaveBeenCalledWith({ kind: 'LaunchMatch' });
  });
});

describe('seats', () => {
  it('show the state of every taken seat and no button for it', () => {
    renderLobby('guest', duel(ready, { occupant: guest }));
    const alpha = within(screen.getByRole('region', { name: 'Alpha' }));
    const bravo = within(screen.getByRole('region', { name: 'Bravo' }));
    expect(alpha.getByText('Ready')).toBeVisible();
    expect(alpha.getByText('Host')).toBeVisible();
    expect(bravo.getByText('Not Ready')).toBeVisible();
    expect(
      bravo.getByText('Not Ready').querySelector('[data-icon-name="circle"]'),
    ).toBeInTheDocument();
    expect(
      alpha.getByText('Ready').querySelector('[data-icon-name="check-circle"]'),
    ).toBeInTheDocument();
    expect(bravo.getByText('You')).toBeVisible();
    expect(alpha.queryByRole('button')).toBeNull();
    expect(bravo.queryByRole('button')).toBeNull();
  });

  it('sends ReassignSeat for the seat the host picks', () => {
    const { onIntent } = renderLobby('host');
    const menu = openMenu('Bravo Seat 1');
    // Occupied and computer seats are refused by the server, so not offered.
    expect(labels(menu)).toEqual(['Move To Alpha Seat 2', 'Replace With AI']);
    fireEvent.click(within(menu).getByText('Move To Alpha Seat 2'));

    expect(onIntent).toHaveBeenCalledWith({
      kind: 'ReassignSeat',
      slotId: 'bravo-1',
      toSide: 'Alpha',
      toSeat: 2,
    });
    const moved = reassignSeat(seats, 'bravo-1', 'Alpha', 2);
    expect(
      moved.find((seat) => seat.slotId === 'alpha-2')?.occupant?.playerId,
    ).toBe('guest');
  });

  it('offers no move when no human seat is free', () => {
    renderLobby(
      'host',
      seats.filter((seat) => seat.slotId !== 'alpha-2'),
    );
    expect(labels(openMenu('Bravo Seat 1'))).toEqual(['Replace With AI']);
  });

  it('lets the host fill an open seat with a computer', () => {
    const { onIntent } = renderLobby('host', duel({}));
    fireEvent.click(screen.getByRole('button', { name: 'Set AI: Bravo Seat' }));
    expect(onIntent).toHaveBeenCalledWith({
      kind: 'SetAiSlot',
      slotId: 'bravo-1',
    });
  });

  it('asks before a computer takes the seat of a player', () => {
    const { onIntent } = renderLobby('host');
    fireEvent.click(
      within(openMenu('Bravo Seat 1')).getByText('Replace With AI'),
    );
    const dialog = screen.getByRole('dialog', { name: 'Replace Gil With AI?' });
    expect(dialog).toHaveTextContent('Gil loses the seat to the computer.');
    expect(onIntent).not.toHaveBeenCalled();
    fireEvent.click(
      within(dialog).getByRole('button', { name: 'Replace With AI' }),
    );
    expect(onIntent).toHaveBeenCalledWith({
      kind: 'SetAiSlot',
      slotId: 'bravo-1',
    });
  });

  it('lets the host open a computer seat again', () => {
    const { onIntent } = renderLobby('host');
    fireEvent.click(within(openMenu('Bravo Seat 2')).getByText('Remove AI'));
    expect(onIntent).toHaveBeenCalledWith({
      kind: 'SetHumanSlot',
      slotId: 'bravo-2',
    });
  });

  it('offers a guest no seat management', () => {
    renderLobby('guest');
    expect(
      screen.queryByRole('button', { name: /^(Manage|Set AI)/ }),
    ).toBeNull();
  });

  it('offers an open seat only to somebody without one', () => {
    renderLobby('guest', duel({}));
    expect(
      screen.getByRole('button', { name: 'Take Seat: Bravo Seat' }),
    ).toBeEnabled();
    expect(screen.queryByRole('button', { name: 'Ready' })).toBeNull();
  });
});

describe('the local room code', () => {
  function showCode() {
    render(<LobbyMenu roomCode="ROOM01" onEndLobby={jest.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Room Code' }));
    return within(
      screen.getByRole('dialog', { name: 'Join on This Computer' }),
    );
  }

  it('makes copying the local code primary and keeps dismissal quiet', async () => {
    const original = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
    const writeText = jest.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    });
    try {
      const dialog = showCode();
      const copy = dialog.getByRole('button', { name: 'Copy Code' });
      const close = dialog.getByRole('button', { name: 'Close' });
      expect(copy).toHaveClass('bg-accent');
      expect(close).toHaveClass('border-transparent');
      expect(close).not.toHaveClass('bg-accent');
      expect(
        dialog.getByText('For another device, use Home Network.'),
      ).toAppearBefore(copy);
      expect(dialog.queryByRole('link', { name: 'Home Network' })).toBeNull();
      fireEvent.click(copy);
      expect(
        await dialog.findByRole('button', { name: 'Copied' }),
      ).toBeVisible();
      expect(writeText).toHaveBeenCalledWith('ROOM01');
      fireEvent.click(close);
      expect(screen.queryByRole('dialog')).toBeNull();
    } finally {
      if (original) Object.defineProperty(navigator, 'clipboard', original);
      else Reflect.deleteProperty(navigator, 'clipboard');
    }
  });

  it('takes another device to the existing network control without starting sharing', async () => {
    const share = jest.fn();
    renderLobby(
      'host',
      seats,
      undefined,
      undefined,
      <details>
        <summary>Home Network</summary>
        <button onClick={share}>Let a Friend Join</button>
      </details>,
    );
    const dialog = showCode();
    const network = dialog.getByRole('link', { name: 'Home Network' });
    const target = document.getElementById(
      network.getAttribute('href')?.slice(1) ?? '',
    );
    expect(target).toContainElement(screen.getByText('Let a Friend Join'));
    fireEvent.click(network);
    expect(screen.queryByRole('dialog')).toBeNull();
    await waitFor(() => expect(target).toHaveFocus());
    expect(screen.getByText('Let a Friend Join')).toBeVisible();
    expect(share).not.toHaveBeenCalled();
  });

  it('keeps Copy Code secondary alongside sign-in and selects the code if copying fails', async () => {
    render(<RoomCode code="ROOM01" />);
    const copy = screen.getByRole('button', { name: 'Copy Code' });
    expect(copy).not.toHaveClass('bg-accent');
    fireEvent.click(copy);
    expect(await screen.findByText(/Copy it by hand/)).toBeVisible();
    expect(window.getSelection()?.toString()).toBe('ROOM01');
  });
});

describe('going away', () => {
  it('lets a guest leave the lobby at once', () => {
    const { onLeave } = renderLobby('guest', duel({}, { occupant: guest }));
    fireEvent.click(screen.getByRole('button', { name: 'Leave Lobby' }));
    expect(onLeave).toHaveBeenCalledTimes(1);
  });

  it('lets the host give up the seat and stay', () => {
    const { onIntent } = renderLobby('host', duel({}));
    fireEvent.click(screen.getByRole('button', { name: 'Leave Seat' }));
    expect(onIntent).toHaveBeenCalledWith({
      kind: 'LeaveSeat',
      slotId: 'alpha-1',
    });
  });

  it('asks the host before the lobby ends and shows why it failed', async () => {
    const onEndLobby = jest.fn(async () => {
      throw new Error('Server is busy');
    });
    render(<LobbyMenu roomCode="ROOM01" onEndLobby={onEndLobby} />);
    fireEvent.click(screen.getByRole('button', { name: 'Lobby Actions' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'End Lobby' }));
    expect(onEndLobby).not.toHaveBeenCalled();
    const dialog = screen.getByRole('dialog', { name: 'End Lobby?' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'End Lobby' }));
    await waitFor(() => expect(dialog).toHaveTextContent('Server is busy'));
  });
});
