/** The controls on a force's page: copy it, and move a slot to lead. */
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import React from 'react';

import { ForcePosition, ForceStatus, ForceType } from '@/types/force';

import ForceDetailPage from '../ForceDetailPage';

const slot = (id: string, number: number, unitId: string | null) => ({
  id,
  slot: number,
  unitId,
  pilotId: null,
  position: number === 1 ? ForcePosition.Lead : ForcePosition.Member,
});

const force = {
  id: 'force-1',
  name: 'Alpha Lance',
  forceType: ForceType.Lance,
  status: ForceStatus.Active,
  assignments: [
    slot('a-1', 1, 'atlas-as7-d'),
    slot('a-2', 2, 'mad-cat-prime'),
    slot('a-3', 3, null),
  ],
  stats: { totalBV: 0, totalTonnage: 0, complete: true },
};

const forceState = {
  loadForces: jest.fn().mockResolvedValue(undefined),
  getForce: () => force,
  validateForce: jest.fn().mockResolvedValue(null),
  cloneForce: jest.fn().mockResolvedValue('force-2'),
  promoteToLead: jest.fn().mockResolvedValue(true),
  isLoading: false,
  error: null,
};
const mockPush = jest.fn();

jest.mock('next/router', () => ({
  useRouter: () => ({ query: { id: 'force-1' }, push: mockPush }),
}));
jest.mock('@/components/shared/Toast', () => ({
  useToast: () => ({ showToast: jest.fn() }),
}));
jest.mock('@/stores/useForceStore', () => ({
  useForceSelector: (selector: (state: typeof forceState) => unknown) =>
    selector(forceState),
}));
jest.mock('@/stores/usePilotStore', () => ({
  usePilotSelector: (selector: (state: object) => unknown) =>
    selector({
      loadPilots: jest.fn().mockResolvedValue(undefined),
      pilots: [],
    }),
}));
jest.mock('@/services/units/UnitSearchService', () => ({
  unitSearchService: {
    initialize: jest.fn().mockResolvedValue(undefined),
    getAllUnits: () =>
      ['atlas-as7-d', 'mad-cat-prime'].map((id) => ({
        id,
        name: id,
        chassis: id,
        variant: id,
        tonnage: 75,
        techBase: 'Inner Sphere',
        weightClass: 'Heavy',
      })),
  },
}));

it('copies the force and opens the copy', async () => {
  render(<ForceDetailPage />);

  fireEvent.click(await screen.findByRole('button', { name: 'Copy Force' }));

  expect(forceState.cloneForce).toHaveBeenCalledWith(
    'force-1',
    'Alpha Lance Copy',
  );
  await waitFor(() =>
    expect(mockPush).toHaveBeenCalledWith('/gameplay/forces/force-2'),
  );
});

it('offers Make Lead on filled slots that are not the lead', async () => {
  render(<ForceDetailPage />);

  const buttons = await screen.findAllByRole('button', { name: 'Make Lead' });
  expect(buttons).toHaveLength(1);
  fireEvent.click(buttons[0]);

  await waitFor(() =>
    expect(forceState.promoteToLead).toHaveBeenCalledWith('a-2'),
  );
});

it('drops the edits of a cancelled Edit dialog', async () => {
  render(<ForceDetailPage />);
  const edit = async () =>
    fireEvent.click(await screen.findByRole('button', { name: /^Edit/ }));
  const name = () => screen.getByRole('textbox', { name: /^Name/ });

  await edit();
  fireEvent.change(name(), { target: { value: 'Cancelled Name' } });
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  await edit();

  expect((name() as HTMLInputElement).value).toBe('Alpha Lance');
});

it('says a force could not be loaded, not that it is missing', async () => {
  const { getForce } = forceState;
  Object.assign(forceState, {
    getForce: () => undefined,
    error: 'Failed to load forces',
  });
  try {
    render(<ForceDetailPage />);
    expect(await screen.findByText('Could Not Load Force')).toBeTruthy();
    expect(screen.queryByText('Force Not Found')).toBeNull();

    // The next load succeeds: the page shows the force without a reload.
    Object.assign(forceState, { getForce, error: null });
    fireEvent.click(screen.getByRole('button', { name: 'Try Again' }));
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Alpha Lance' }),
    ).toBeTruthy();
  } finally {
    Object.assign(forceState, { getForce, error: null });
  }
});
