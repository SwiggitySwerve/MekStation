/** Mounts the encounter detail page over empty force and pilot stores. */
import { act, render } from '@testing-library/react';
import React from 'react';

import { ToastProvider } from '@/components/shared/Toast';
import EncounterDetailPage from '@/pages/gameplay/encounters/[id]';
import { useForceStore } from '@/stores/useForceStore';
import { usePilotStore } from '@/stores/usePilotStore';

export async function mountEncounterPage(): Promise<void> {
  useForceStore.setState({
    forces: [],
    loadForces: jest.fn(async () => undefined) as never,
  });
  usePilotStore.setState({
    pilots: [],
    loadPilots: jest.fn(async () => undefined) as never,
  });
  await act(async () => {
    render(
      <ToastProvider>
        <EncounterDetailPage />
      </ToastProvider>,
    );
  });
}
