import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import React from 'react';

import type { IForce } from '@/types/force';

const mockShowToast = jest.fn();

const force = {
  id: 'force-1',
  name: 'Alpha Lance',
  forceType: 'Lance',
  assignments: [
    {
      id: 'assignment-1',
      unitId: 'custom-1',
      pilotId: null,
      position: 'lead',
      slot: 1,
    },
  ],
} as unknown as IForce;

const forceState = {
  loadForces: jest.fn().mockResolvedValue(undefined),
  getForce: jest.fn(() => force),
  updateForce: jest.fn(),
  deleteForce: jest.fn(),
  validateForce: jest.fn().mockResolvedValue(null),
  assignPilot: jest.fn(),
  assignUnit: jest.fn(),
  clearAssignment: jest.fn(),
  swapAssignments: jest.fn(),
  isLoading: false,
  error: null,
  clearError: jest.fn(),
};

const pilotState = {
  loadPilots: jest.fn().mockResolvedValue(undefined),
  pilots: [],
};

jest.mock('next/router', () => ({
  useRouter: () => ({ query: { id: 'force-1' }, push: jest.fn() }),
}));

jest.mock('@/components/shared/Toast', () => ({
  useToast: () => ({ showToast: mockShowToast }),
}));

jest.mock('@/components/ui', () => ({
  PageLayout: ({ children }: { children: React.ReactNode }) => (
    <main data-testid="force-detail-page">{children}</main>
  ),
  PageError: ({ title }: { title: string }) => <div>{title}</div>,
}));

jest.mock('@/components/force', () => ({
  ForceBuilder: ({
    onSwapAssignments,
  }: {
    onSwapAssignments: (firstId: string, secondId: string) => void;
  }) => (
    <button onClick={() => onSwapAssignments('assignment-1', 'assignment-2')}>
      Swap slots
    </button>
  ),
  PilotSelector: () => null,
  UnitSelector: () => null,
}));

jest.mock(
  '@/pages-modules/gameplay/forces/detail/ForceDetailPage.sections',
  () => ({
    ForceErrorBanner: () => null,
    ForceHeaderActions: () => null,
    ForceLoadingState: () => <div data-testid="force-loading-state" />,
  }),
);

jest.mock(
  '@/pages-modules/gameplay/forces/detail/ForceDetailPage.modals',
  () => ({
    EditNameModal: () => null,
  }),
);

jest.mock('@/services/units/UnitSearchService', () => ({
  unitSearchService: {
    getLabels: async () => new Map(),
  },
}));

jest.mock('@/stores/useForceStore', () => ({
  useForceSelector: (selector: (state: typeof forceState) => unknown) =>
    selector(forceState),
}));

jest.mock('@/stores/usePilotStore', () => ({
  usePilotSelector: (selector: (state: typeof pilotState) => unknown) =>
    selector(pilotState),
}));

import ForceDetailPage from '../ForceDetailPage';

describe('ForceDetailPage', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it.each([
    { success: false, message: 'Failed to swap assignments', variant: 'error' },
    {
      success: true,
      message: 'Assignments swapped successfully',
      variant: 'success',
    },
  ])(
    'reports $variant feedback for a swap after refreshing',
    async ({ success, message, variant }) => {
      forceState.swapAssignments.mockResolvedValueOnce(success);
      render(<ForceDetailPage />);

      fireEvent.click(
        await screen.findByRole('button', { name: 'Swap slots' }),
      );

      await waitFor(() => {
        expect(mockShowToast).toHaveBeenCalledWith({ message, variant });
      });
      expect(mockShowToast).toHaveBeenCalledTimes(1);
      expect(forceState.swapAssignments).toHaveBeenCalledWith(
        'assignment-1',
        'assignment-2',
      );
      // A saved swap is in the store already; a failed one loads the list.
      expect(forceState.loadForces).toHaveBeenCalledTimes(success ? 1 : 2);
    },
  );
});
