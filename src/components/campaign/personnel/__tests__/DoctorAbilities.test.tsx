/** Buying Edge and abilities for a doctor, over the live campaign roster. */
import '@testing-library/jest-dom';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import React from 'react';

import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';

import { ToastProvider } from '@/components/shared/Toast';
import { toughnessScore } from '@/lib/campaign/personnel/toughness';
import { getPilotRepository } from '@/services/pilots';
import {
  drain,
  serverPilot,
} from '@/stores/__tests__/heldPilotRequests.test-helpers';
import {
  buildBattleWorld,
  resetDayWorld,
} from '@/stores/campaign/__tests__/campaignDayWorld.test-helpers';
import { buyEdge } from '@/stores/campaign/doctorActions';
import { useCampaignPersistenceStore } from '@/stores/campaign/useCampaignPersistenceStore';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';
import {
  resetCampaignStore,
  useCampaignStore as campaignStore,
} from '@/stores/campaign/useCampaignStore';
import { usePilotStore } from '@/stores/usePilotStore';
import { CampaignPilotStatus } from '@/types/campaign/CampaignPilotStatus';
import { createGuestCoopSession } from '@/types/campaign/CoopSession';
import { CampaignPersonnelRole } from '@/types/campaign/enums/CampaignPersonnelRole';
import { MarketExperienceLevel } from '@/types/campaign/markets/marketTypes';

import { PersonnelSidePanel } from '../PersonnelSidePanel';

const roster = () => useCampaignRosterStore.getState();
const doc = () => roster().pilots.find(({ pilotId }) => pilotId === 'doc')!;
const campaign = () => campaignStore().getState().campaign!;

function open(tab: string, overrides: Partial<ICampaignRosterEntry> = {}) {
  roster().addPilot({
    pilotId: 'doc',
    pilotName: 'Bo',
    status: CampaignPilotStatus.Active,
    wounds: 0,
    recoveryTime: 0,
    xp: 115,
    campaignXpEarned: 0,
    campaignKills: 0,
    campaignMissions: 0,
    primaryRole: CampaignPersonnelRole.DOCTOR,
    experienceLevel: MarketExperienceLevel.REGULAR,
    rankIndex: 0,
    hireDate: new Date('3024-01-01T00:00:00Z'),
    ...overrides,
  });
  render(<PersonnelSidePanel pilotId="doc" isOpen onClose={() => {}} />);
  fireEvent.click(screen.getByRole('tab', { name: tab }));
}

const useSupportEdge = (on: boolean) =>
  campaignStore()
    .getState()
    .updateCampaign({ options: { ...campaign().options, useSupportEdge: on } });

const row = (name: string) =>
  within(screen.getByRole('heading', { name }).closest('li')!);

beforeEach(() => {
  resetCampaignStore();
  roster().reset();
  useCampaignPersistenceStore.getState().reset();
  campaignStore().getState().createCampaign('Clinic', 'mercenary');
  roster().initRoster(campaign().id);
  useSupportEdge(true);
});

const buyOnePoint = () =>
  act(async () => {
    fireEvent.click(row('Edge').getByRole('button', { name: 'Buy (10 XP)' }));
  });

it('sells a doctor Edge and an ability for their experience', async () => {
  open('Abilities');
  await buyOnePoint();
  expect(doc()).toMatchObject({ edge: 1, xp: 105 });
  expect(row('Edge').getByText('1 of 1 left')).toBeVisible();

  fireEvent.click(
    row('Trauma Surgeon').getByRole('button', { name: 'Buy (100 XP)' }),
  );
  expect(doc()).toMatchObject({ doctorAbilities: ['trauma_surgeon'], xp: 5 });
  expect(row('Trauma Surgeon').getByText('Owned')).toBeVisible();
  expect(
    row('Edge').getByRole('button', { name: 'Buy (10 XP)' }),
  ).toBeDisabled();
  expect(useCampaignPersistenceStore.getState().dirty).toBe(true);
});

it('says what a doctor lacks for an ability', () => {
  open('Abilities', { xp: 500 });
  const care = row('Expert Holistic Care');
  expect(care.getByRole('button', { name: 'Buy (200 XP)' })).toBeDisabled();
  expect(care.getByText('Needs a Veteran doctor.')).toBeVisible();
});

it('stops at ten points of Edge', () => {
  open('Abilities', { edge: 10 });
  expect(row('Edge').queryByRole('button')).toBeNull();
});

it('sells no Edge while it is off, and says that bought points wait', async () => {
  useSupportEdge(false);
  open('Abilities', { edge: 2 });
  expect(row('Edge').queryByRole('button')).toBeNull();
  expect(
    row('Edge').getByText(/^Edge For Doctors is off in the options\./),
  ).toBeVisible();
  expect(await buyEdge('doc')).toMatchObject({ applied: false });
  expect(doc()).toMatchObject({ edge: 2, xp: 115 });
});

it('does not mention Edge to a doctor without any while it is off', () => {
  useSupportEdge(false);
  open('Abilities');
  expect(screen.queryByRole('heading', { name: 'Edge' })).toBeNull();
  expect(row('Trauma Surgeon').getByRole('button')).toBeEnabled();
});

it('sells nothing to a guest or for somebody who has left', () => {
  open('Abilities', { status: CampaignPilotStatus.Retired });
  for (const button of screen.getAllByRole('button', { name: /^Buy/ }))
    expect(button).toBeDisabled();
});

it('shows a guest no buttons', () => {
  campaignStore()
    .getState()
    .updateCampaign({ coopSession: createGuestCoopSession('match', 'ABCDEF') });
  open('Abilities');
  expect(screen.queryByRole('button', { name: /^Buy/ })).toBeNull();
});

it('offers other support staff no doctor abilities', () => {
  open('Abilities', { primaryRole: CampaignPersonnelRole.MEK_TECH });
  expect(screen.queryByRole('heading', { name: 'Edge' })).toBeNull();
});

describe('someone who treats patients as a second job', () => {
  const treats = { secondaryRole: CampaignPersonnelRole.DOCTOR };

  afterEach(resetDayWorld);

  it('sells a technician Edge for their experience, and no abilities', async () => {
    usePilotStore.setState({ vaultLoaded: true });
    open('Abilities', {
      ...treats,
      primaryRole: CampaignPersonnelRole.MEK_TECH,
    });
    await buyOnePoint();
    expect(doc()).toMatchObject({ edge: 1, xp: 105 });
    expect(
      screen.queryByRole('heading', { name: 'Trauma Surgeon' }),
    ).toBeNull();
  });

  it('shows nothing of it while Edge is off', () => {
    useSupportEdge(false);
    open('Abilities', {
      ...treats,
      primaryRole: CampaignPersonnelRole.MEK_TECH,
    });
    expect(
      screen.queryByRole('heading', { name: 'Doctor Abilities' }),
    ).toBeNull();
  });

  it('sells a pilot Edge for the experience on their record', async () => {
    resetDayWorld();
    const world = await buildBattleWorld('single');
    const { pilotId } = world;
    getPilotRepository().addXp(pilotId, 15);
    await act(async () => {
      const loading = usePilotStore.getState().loadPilots();
      await drain(world.held);
      await loading;
    });
    const { campaign: open } = world.store.getState();
    world.store.getState().updateCampaign({
      options: { ...open!.options, useSupportEdge: true },
    });
    roster().applyPilotPatches(new Map([[pilotId, treats]]));
    const entry = () => roster().pilots.find((one) => one.pilotId === pilotId)!;
    const { xp } = entry();
    const before = serverPilot(pilotId)!.career!.xp;

    render(
      <ToastProvider>
        <PersonnelSidePanel pilotId={pilotId} isOpen onClose={() => {}} />
      </ToastProvider>,
    );
    fireEvent.click(screen.getByRole('tab', { name: 'Abilities' }));
    await buyOnePoint();
    await act(() => drain(world.held));

    expect(entry()).toMatchObject({ edge: 1, xp });
    expect(serverPilot(pilotId)!.career!.xp).toBe(before - 10);
    expect(row('Edge').getByText('1 of 1 left')).toBeVisible();
    expect(
      row('Edge').getByRole('button', { name: 'Buy (10 XP)' }),
    ).toBeDisabled();
  });
});

it('shows the Toughness score only in a campaign that uses it', () => {
  open('Service');
  expect(screen.queryByText('Toughness')).toBeNull();
});

it.each([1, 0, -1])('shows a Toughness score of %i', (score) => {
  const options = { ...campaign().options, useToughness: true };
  let rngSeed = 0;
  while (toughnessScore({ ...campaign(), options, rngSeed }, 'doc') !== score)
    rngSeed += 1;
  campaignStore().getState().updateCampaign({ options, rngSeed });
  open('Service');
  expect(screen.getByText('Toughness').parentElement).toHaveTextContent(
    `Toughness${score > 0 ? '+1' : score}`,
  );
});
