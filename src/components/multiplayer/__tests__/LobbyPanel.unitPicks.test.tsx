/** Choosing units in the lobby of a match with hidden information. */
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import React from 'react';

import type { IMatchSeat } from '@/types/multiplayer/Lobby';
import type { ILobbyUpdated, IOwnPicks } from '@/types/multiplayer/Protocol';

import { customUnitApiService } from '@/services/units/CustomUnitApiService';
import { listQuickGameSavedDesigns } from '@/services/units/quickGameSavedDesigns';
import { usePilotStore } from '@/stores/usePilotStore';
import { defaultSeats } from '@/types/multiplayer/Lobby';
import { UnitPickSchema } from '@/types/multiplayer/UnitPick';
import { IPilot, PilotStatus } from '@/types/pilot';
import { isAtHomeDoor } from '@/utils/browserPage';

import { LobbyPanel } from '../LobbyPanel';

jest.mock('@/services/units/CanonicalUnitService', () => ({
  getCanonicalUnitService: () => ({
    getIndex: async () => [
      {
        id: 'griffin-grf-1n',
        chassis: 'Griffin',
        variant: 'GRF-1N',
        name: 'Griffin GRF-1N',
        tonnage: 55,
      },
    ],
  }),
}));
jest.mock('@/services/units/CustomUnitApiService', () => ({
  customUnitApiService: { list: jest.fn() },
}));
jest.mock('@/services/units/quickGameSavedDesigns', () => ({
  listQuickGameSavedDesigns: jest.fn(),
}));
jest.mock('@/utils/browserPage', () => ({
  ...jest.requireActual('@/utils/browserPage'),
  isAtHomeDoor: jest.fn(),
}));

const ACE = {
  id: 'pilot-ace',
  name: 'Ace Ann',
  status: PilotStatus.Active,
  skills: { gunnery: 2, piloting: 3 },
  abilities: [
    { abilityId: 'sniper', acquiredDate: '3050-01-01' },
    {
      abilityId: 'blood_stalker',
      acquiredDate: '3050-01-01',
      designation: {
        kind: 'target',
        targetUnitId: 'opponent-1',
        displayLabel: 'Enemy',
      },
    },
  ],
} as unknown as IPilot;

const [alpha, bravo] = defaultSeats('1v1') as [IMatchSeat, IMatchSeat];
const host = { playerId: 'host', displayName: 'Hana' };
const guest = { playerId: 'guest', displayName: 'Gil' };
const GRIFFIN = { unitRef: 'griffin-grf-1n' };
const DUEL = [
  { ...alpha, occupant: host },
  { ...bravo, occupant: guest },
];

const realFetch = globalThis.fetch;
beforeEach(() => {
  jest.mocked(isAtHomeDoor).mockReturnValue(false);
  jest.mocked(customUnitApiService.list).mockReset().mockResolvedValue([]);
  jest.mocked(listQuickGameSavedDesigns).mockReset().mockResolvedValue([]);
  globalThis.fetch = jest.fn(async () => ({
    json: async () => ({ data: {} }),
  })) as unknown as typeof fetch;
  usePilotStore.setState({
    pilots: [ACE],
    loadPilots: jest.fn().mockResolvedValue(undefined),
    isLoading: false,
    error: null,
  });
});
afterEach(() => {
  globalThis.fetch = realFetch;
});

async function open({
  me = 'host',
  seats = DUEL,
  units = {},
  unitsPerPlayer,
}: {
  readonly me?: string;
  readonly seats?: readonly IMatchSeat[];
  readonly units?: IOwnPicks['units'];
  readonly unitsPerPlayer?: number;
} = {}) {
  const onIntent = jest.fn();
  const envelope = { matchId: 'match-1', ts: '2026-12-24T00:00:00.000Z' };
  const lobbyState: ILobbyUpdated = {
    ...envelope,
    kind: 'LobbyUpdated',
    status: 'lobby',
    hostPlayerId: 'host',
    seats: [...seats],
    match: {
      mapRadius: 8,
      goal: 'Destroy All',
      rules: [],
      units: {},
      hiddenInformation: true,
      choosesUnits: true,
      unitsPerPlayer,
    },
  };
  render(
    <LobbyPanel
      lobbyState={lobbyState}
      ownPicks={{ ...envelope, kind: 'OwnPicks', units }}
      myPlayerId={me}
      onIntent={onIntent}
      onLeave={jest.fn()}
    />,
  );
  await act(async () => undefined);
  return onIntent;
}

const row = (slotId: string): HTMLElement =>
  document.querySelector<HTMLElement>(`[data-slot-id="${slotId}"]`)!;
const status = (): HTMLElement => screen.getByRole('status');

it('lets a player choose for their own seat before Ready', async () => {
  const onIntent = await open();
  expect(status()).toHaveTextContent(/^Choose your unit\./);
  expect(screen.getByRole('button', { name: 'Ready' })).toBeDisabled();
  expect(
    screen.queryByRole('button', { name: /^Bravo 1 Unit/ }),
  ).not.toBeInTheDocument();

  fireEvent.click(
    screen.getByRole('button', { name: 'Alpha 1 Unit: Choose Unit' }),
  );
  fireEvent.click(
    await screen.findByRole('button', { name: 'Choose Griffin GRF-1N' }),
  );
  expect(onIntent).toHaveBeenCalledWith({
    kind: 'PickUnit',
    slotId: 'alpha-1',
    unit: GRIFFIN,
  });
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
});

it('lets a home guest choose a stock unit without reading a personal library', async () => {
  jest.mocked(isAtHomeDoor).mockReturnValue(true);
  jest
    .mocked(customUnitApiService.list)
    .mockRejectedValue(new Error('No library'));
  const onIntent = await open({ me: 'guest' });
  fireEvent.click(
    screen.getByRole('button', { name: 'Bravo 1 Unit: Choose Unit' }),
  );
  const stock = await screen.findByRole('button', {
    name: 'Choose Griffin GRF-1N',
  });
  expect(
    screen.queryByText('Your saved designs could not be loaded.'),
  ).toBeNull();
  expect(customUnitApiService.list).not.toHaveBeenCalled();
  expect(listQuickGameSavedDesigns).not.toHaveBeenCalled();
  fireEvent.click(stock);
  expect(onIntent).toHaveBeenCalledWith({
    kind: 'PickUnit',
    slotId: 'bravo-1',
    unit: GRIFFIN,
  });
});

it('warns when the local library fails and keeps stock choices available', async () => {
  jest
    .mocked(customUnitApiService.list)
    .mockRejectedValue(new Error('Read failed'));
  await open();
  fireEvent.click(
    screen.getByRole('button', { name: 'Alpha 1 Unit: Choose Unit' }),
  );
  expect(
    await screen.findByText('Your saved designs could not be loaded.'),
  ).toBeInTheDocument();
  expect(
    screen.getByRole('button', { name: 'Choose Griffin GRF-1N' }),
  ).toBeEnabled();
});

it('names the own unit alone, and nothing of the others', async () => {
  await open({
    me: 'guest',
    units: { 'bravo-1': GRIFFIN },
  });
  expect(row('alpha-1')).toHaveTextContent(/^Hana.*Host.*Not Ready$/);
  expect(within(row('alpha-1')).queryByRole('button')).toBeNull();
  expect(
    screen.getByRole('button', { name: 'Bravo 1 Unit: Griffin GRF-1N' }),
  ).toBeInTheDocument();
  expect(status()).toHaveTextContent(/^Press Ready\./);
  expect(screen.getByRole('button', { name: 'Ready' })).toBeEnabled();
});

it('sends a saved pilot with abilities, without a sworn target', async () => {
  const onIntent = await open({ units: { 'alpha-1': GRIFFIN } });
  fireEvent.click(
    screen.getByRole('button', {
      name: 'Alpha 1 Pilot: Alpha 1 Pilot, Gunnery 4, Piloting 5',
    }),
  );
  fireEvent.change(screen.getByLabelText('Saved Pilot'), {
    target: { value: ACE.id },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Save Pilot' }));
  const { unit } = onIntent.mock.calls[0][0];
  expect(unit).toEqual({
    ...GRIFFIN,
    pilotRef: 'Ace Ann',
    gunnery: 2,
    piloting: 3,
    abilities: ['sniper', 'blood_stalker'],
  });
  expect(UnitPickSchema.safeParse(unit).success).toBe(true);
});

describe('a computer seat', () => {
  const computer: IMatchSeat = { ...bravo, kind: 'ai', ready: true };

  it('is no choice of a host who plays', async () => {
    await open({ seats: [{ ...alpha, occupant: host }, computer] });
    expect(row('bravo-1')).toHaveTextContent('Unit Drawn at Launch');
    expect(
      screen.queryByRole('button', { name: /^Bravo 1 Unit/ }),
    ).not.toBeInTheDocument();
  });

  it('is one of a host without a seat', async () => {
    const onIntent = await open({
      seats: [{ ...alpha, occupant: guest }, computer],
    });
    expect(
      screen.queryByRole('button', { name: /^Alpha 1 Unit/ }),
    ).not.toBeInTheDocument();
    fireEvent.click(
      screen.getByRole('button', { name: 'Bravo 1 Unit: Choose Unit' }),
    );
    fireEvent.click(
      await screen.findByRole('button', { name: 'Choose Griffin GRF-1N' }),
    );
    expect(onIntent).toHaveBeenCalledWith({
      kind: 'PickUnit',
      slotId: 'bravo-1',
      unit: GRIFFIN,
    });
  });
});

describe('a player with two units', () => {
  const [one, two, three, four, enemy] = defaultSeats('4v1') as IMatchSeat[];
  const seats = [
    { ...one!, occupant: host },
    { ...two!, occupant: host },
    { ...three!, occupant: guest },
    four!,
    { ...enemy!, occupant: { playerId: 'mika', displayName: 'Mika' } },
  ];

  it('is told how many are missing, and readies both seats at once', async () => {
    const onIntent = await open({
      seats,
      unitsPerPlayer: 2,
      units: { 'alpha-1': GRIFFIN },
    });
    expect(status()).toHaveTextContent(
      /^Choose 1 more unit and fill Alpha 4\. Waiting for Gil and Mika to get ready\.$/,
    );
    expect(screen.getByRole('button', { name: 'Ready' })).toBeDisabled();
    expect(
      screen.getByRole('button', { name: 'Alpha 2 Unit: Choose Unit' }),
    ).toBeEnabled();
    // The host has as many as allowed.
    expect(screen.queryByRole('button', { name: /^Take Seat/ })).toBeNull();
    fireEvent.click(
      screen.getByRole('button', { name: 'Manage Alpha Seat 2' }),
    );
    fireEvent.click(screen.getByRole('menuitem', { name: 'Leave This Seat' }));
    expect(onIntent).toHaveBeenCalledWith({
      kind: 'LeaveSeat',
      slotId: 'alpha-2',
    });
  });

  it('may take one more seat on the own side alone', async () => {
    const open5 = seats.map((seat) =>
      seat.slotId === 'bravo-1' ? { ...seat, occupant: null } : seat,
    );
    const onIntent = await open({
      me: 'guest',
      seats: open5,
      unitsPerPlayer: 2,
      units: { 'alpha-3': GRIFFIN },
    });
    expect(screen.getAllByRole('button', { name: /^Take Seat/ })).toHaveLength(
      1,
    );
    fireEvent.click(
      screen.getByRole('button', { name: 'Take Seat: Alpha Seat 4' }),
    );
    expect(onIntent).toHaveBeenCalledWith({
      kind: 'OccupySeat',
      slotId: 'alpha-4',
    });
    expect(screen.getByRole('button', { name: 'Ready' })).toBeEnabled();
  });
});
