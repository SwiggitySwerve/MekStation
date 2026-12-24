/** The Forces page's controls, on the real campaign and roster stores. */
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { useStore } from 'zustand';

import type { ICoopSession } from '@/types/campaign/CoopSession';

import { useCampaignPersistenceStore } from '@/stores/campaign/useCampaignPersistenceStore';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';
import {
  resetCampaignStore,
  useCampaignStore as getCampaignStore,
} from '@/stores/campaign/useCampaignStore';
import {
  createGuestCoopSession,
  createHostCoopSession,
} from '@/types/campaign/CoopSession';

import { ForceAssignments } from '../ForceAssignments';

const UNITS = ['Atlas', 'Marauder'].map((unitName) => ({
  unitId: `unit-${unitName.toLowerCase()}`,
  unitName,
  chassisVariant: unitName,
  readiness: 'Ready' as const,
}));

function Page() {
  const campaign = useStore(getCampaignStore(), (state) => state.campaign);
  return campaign && <ForceAssignments campaign={campaign} />;
}

function open(coopSession?: ICoopSession): string {
  const store = getCampaignStore();
  const id = store.getState().createCampaign('Two Forces', 'mercenary');
  const base = store.getState().campaign!;
  const root = base.forces.get(base.rootForceId)!;
  store.getState().switchCampaign({
    ...base,
    coopSession,
    forces: new Map([
      [root.id, { ...root, unitIds: UNITS.map(({ unitId }) => unitId) }],
    ]),
  });
  useCampaignRosterStore.setState({ campaignId: id, units: UNITS });
  render(<Page />);
  return root.id;
}

/** Unit names by force name, as the campaign's saved copy holds them. */
function saved(): Record<string, string[]> {
  act(() => {
    void getCampaignStore().getState().saveCampaign();
  });
  const { forces } = getCampaignStore().getState().campaign!;
  return Object.fromEntries(
    Array.from(forces.values()).map((force) => [force.name, force.unitIds]),
  );
}

async function addForce(name: string): Promise<void> {
  fireEvent.change(screen.getByLabelText('New Force Name'), {
    target: { value: name },
  });
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Add Force' }));
  });
}

async function move(unit: string, force: string): Promise<void> {
  const select = screen.getByLabelText(unit);
  const option = within(select).getByRole<HTMLOptionElement>('option', {
    name: force,
  });
  await act(async () => {
    fireEvent.change(select, { target: { value: option.value } });
  });
}

beforeEach(() => {
  window.localStorage.clear();
  resetCampaignStore();
  useCampaignRosterStore.getState().reset();
  useCampaignPersistenceStore.getState().reset();
});
afterEach(() => {
  useCampaignPersistenceStore.getState().reset();
  jest.restoreAllMocks();
});

it('makes a force and moves a unit into it and back', async () => {
  const rootId = open();
  await addForce('Second Lance');
  expect(screen.getByLabelText('New Force Name')).toHaveValue('');

  await move('Marauder', 'Second Lance');
  expect(saved()).toEqual({
    'Two Forces': ['unit-atlas'],
    'Second Lance': ['unit-marauder'],
  });
  const added = Array.from(
    getCampaignStore().getState().campaign!.forces.values(),
  ).find((force) => force.name === 'Second Lance')!;
  expect(added.parentForceId).toBe(rootId);
  expect(
    getCampaignStore().getState().campaign!.forces.get(rootId)!.subForceIds,
  ).toEqual([added.id]);

  await move('Marauder', 'Two Forces');
  expect(saved()).toEqual({
    'Two Forces': ['unit-atlas', 'unit-marauder'],
    'Second Lance': [],
  });
});

it('refuses a second force with the same name', async () => {
  open();
  await addForce('Second Lance');
  await addForce('second lance');
  expect(screen.getByRole('alert')).toHaveTextContent(
    'Another force already has this name.',
  );
  expect(Object.keys(saved())).toHaveLength(2);
});

it('puts the forces back when a co-op save is refused', async () => {
  open(createHostCoopSession('ABC234', 'match-1'));
  jest
    .spyOn(useCampaignPersistenceStore.getState(), 'saveCampaign')
    .mockResolvedValue({ status: 'error', errorMessage: 'offline' });
  await addForce('Second Lance');
  await waitFor(() =>
    expect(screen.getByRole('alert')).toHaveTextContent('was not saved'),
  );
  expect(Object.keys(saved())).toEqual(['Two Forces']);
});

it('offers a guest nothing to change', () => {
  open(createGuestCoopSession('match-1', 'ABC234'));
  expect(screen.queryByText('Units by Force')).toBeNull();
});
