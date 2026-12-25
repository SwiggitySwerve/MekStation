/** Before a campaign battle the player loads their own vehicles, not the enemy's. */
import { act, fireEvent, render, screen } from '@testing-library/react';

import type { IUpdateEncounterInput } from '@/types/encounter';
import type { IForce } from '@/types/force';

import { useStartRides } from '@/pages-modules/gameplay/encounters/useStartRides';
import PreBattlePage from '@/pages/gameplay/encounters/[id]/pre-battle';

jest.mock('next/router', () => ({
  useRouter: () => ({
    query: { id: 'enc-1', campaignId: 'camp-1' },
    asPath: '/gameplay/encounters/enc-1/pre-battle?campaignId=camp-1',
    push: jest.fn(),
    isReady: true,
  }),
}));
jest.mock('@/components/shared/Toast', () => ({
  useToast: () => ({ showToast: jest.fn() }),
}));
// Each force has a platoon with a vehicle to ride in.
jest.mock('@/pages-modules/gameplay/encounters/useStartRides', () => ({
  useStartRides: jest.fn((force?: { readonly id: string }) =>
    force ? { [`${force.id}-men`]: [`${force.id}-apc`] } : {},
  ),
}));

const DATE = '2026-04-01T00:00:00.000Z';
const arrivals = { 'theirs-men': 3 };
const force = (id: string) => ({
  id,
  name: id,
  forceType: 'lance',
  status: 'active',
  childIds: [],
  assignments: ['men', 'apc'].map((unit, index) => ({
    id: `${id}-${unit}`,
    pilotId: null,
    unitId: unit === 'men' ? 'infantry:men' : 'vehicles:apc',
    position: 'member',
    slot: index + 1,
  })),
  stats: {
    totalBV: 0,
    totalTonnage: 0,
    assignedPilots: 0,
    assignedUnits: 2,
    emptySlots: 0,
    averageSkill: null,
  },
  createdAt: DATE,
  updatedAt: DATE,
});
const reference = (forceId: string) => ({
  forceId,
  forceName: forceId,
  totalBV: 1000,
  unitCount: 2,
});

const realFetch = global.fetch;
let stored: IUpdateEncounterInput & { readonly id: string };

beforeEach(() => {
  stored = {
    id: 'enc-1',
    name: 'Relief',
    status: 'ready',
    playerForce: reference('mine'),
    opponentForce: reference('theirs'),
    mapConfig: {
      radius: 6,
      terrain: 'clear',
      playerDeploymentZone: 'south',
      opponentDeploymentZone: 'north',
      arrivals,
    },
    victoryConditions: [{ type: 'destroy_all' }],
    optionalRules: [],
    createdAt: DATE,
    updatedAt: DATE,
  } as unknown as typeof stored;
  global.fetch = jest.fn(async (url: unknown, init?: RequestInit) => {
    if (init?.method === 'PATCH')
      stored = { ...stored, ...JSON.parse(String(init.body)) };
    const body =
      String(url) === '/api/encounters'
        ? { encounters: [stored] }
        : {
            success: true,
            forces: [force('mine'), force('theirs')],
            pilots: [],
            units: [],
          };
    return { ok: true, status: 200, json: async () => body } as Response;
  }) as typeof fetch;
});
afterEach(() => {
  global.fetch = realFetch;
});

it('offers and saves the ride of the own platoon only', async () => {
  render(<PreBattlePage />);
  const starts = await screen.findByRole('combobox', { name: /: Starts$/ });
  expect(starts).toHaveAttribute('data-testid', 'ride-mine-men');
  // The turns the campaign set decide who may ride where.
  expect(useStartRides).toHaveBeenCalledWith(
    expect.objectContaining<Partial<IForce>>({ id: 'mine' }),
    undefined,
    arrivals,
  );

  await act(async () => {
    fireEvent.change(starts, { target: { value: 'mine-apc' } });
  });
  expect(stored.mapConfig).toMatchObject({
    arrivals,
    aboard: { 'mine-men': 'mine-apc' },
  });
});
