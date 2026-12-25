/** Choosing units in the lobby of a match with hidden information. */
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import React from 'react';

import type { IMatchSeat } from '@/types/multiplayer/Lobby';
import type { ILobbyUpdated, IOwnPicks } from '@/types/multiplayer/Protocol';

import { usePilotStore } from '@/stores/usePilotStore';
import { defaultSeats } from '@/types/multiplayer/Lobby';
import { UnitPickSchema } from '@/types/multiplayer/UnitPick';
import { IPilot, PilotStatus } from '@/types/pilot';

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
  customUnitApiService: { list: async () => [] },
}));
jest.mock('@/services/units/quickGameSavedDesigns', () => ({
  listQuickGameSavedDesigns: async () => [],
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
  pickedSlots = [],
  picks = {},
}: {
  readonly me?: string;
  readonly seats?: readonly IMatchSeat[];
  readonly pickedSlots?: string[];
  readonly picks?: Partial<IOwnPicks>;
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
      pickedSlots,
    },
  };
  render(
    <LobbyPanel
      lobbyState={lobbyState}
      ownPicks={{ ...envelope, kind: 'OwnPicks', computers: {}, ...picks }}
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
  expect(row('bravo-1')).toHaveTextContent('Choosing a Unit');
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

it('names the own unit alone; of the others only that they have one', async () => {
  await open({
    me: 'guest',
    pickedSlots: ['alpha-1', 'bravo-1'],
    picks: { own: GRIFFIN },
  });
  expect(row('alpha-1')).toHaveTextContent('Unit Chosen');
  expect(within(row('alpha-1')).queryByRole('button')).toBeNull();
  expect(
    screen.getByRole('button', { name: 'Bravo 1 Unit: Griffin GRF-1N' }),
  ).toBeInTheDocument();
  expect(status()).toHaveTextContent(/^Press Ready\./);
  expect(screen.getByRole('button', { name: 'Ready' })).toBeEnabled();
});

it('sends a saved pilot with abilities, without a sworn target', async () => {
  const onIntent = await open({
    pickedSlots: ['alpha-1'],
    picks: { own: GRIFFIN },
  });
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
