/** The Forces page counts the units of a force with those of its sub-forces. */
import '@testing-library/jest-dom';
import { render, screen } from '@testing-library/react';

import ForcesPage from '@/pages/gameplay/campaigns/[id]/forces';
import {
  addForce,
  moveLanceUnder,
  moveUnitToForce,
} from '@/stores/campaign/campaignForceActions';
import { useCampaignPersistenceStore } from '@/stores/campaign/useCampaignPersistenceStore';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';
import {
  resetCampaignStore,
  useCampaignStore as campaignStore,
} from '@/stores/campaign/useCampaignStore';
import { FormationLevel } from '@/types/campaign/enums';

const mockQuery: Record<string, string> = {};
jest.mock('next/router', () => ({
  useRouter: () => ({ query: mockQuery, push: jest.fn(), replace: jest.fn() }),
}));
jest.mock('@/components/campaign/CampaignNavigation', () => ({
  CampaignNavigation: () => <nav />,
}));
jest.mock('@/components/campaign/coop', () => ({
  CampaignCoopRouteSurfaceConnected: () => null,
}));

const forceNamed = (name: string) =>
  [...campaignStore().getState().campaign!.forces.values()].find(
    (force) => force.name === name,
  )!.id;

it('counts the units of a lance in its company and in the whole command', async () => {
  resetCampaignStore();
  useCampaignPersistenceStore.getState().reset();
  const id = campaignStore().getState().createCampaign('Count', 'mercenary');
  mockQuery.id = id;
  useCampaignRosterStore.getState().initRoster(id);
  useCampaignRosterStore.getState().addUnit({
    unitId: 'u1',
    unitName: 'Locust LCT-1V',
    chassisVariant: 'Locust LCT-1V',
    readiness: 'Ready',
  });
  await addForce('Able', FormationLevel.COMPANY);
  await addForce('Fire', FormationLevel.LANCE);
  await moveUnitToForce('u1', forceNamed('Fire'));
  await moveLanceUnder(forceNamed('Fire'), forceNamed('Able'));

  render(<ForcesPage />);
  expect(screen.getAllByText('1 unit')).toHaveLength(3);
});
